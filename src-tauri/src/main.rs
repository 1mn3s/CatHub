#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use flate2::read::GzDecoder;
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Component, Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};

#[cfg(unix)]
use std::os::unix::{fs::PermissionsExt, process::CommandExt as UnixCommandExt};
#[cfg(windows)]
use std::os::windows::{io::AsRawHandle, process::CommandExt};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
const NODE_BIN: &str = "node.exe";
#[cfg(not(windows))]
const NODE_BIN: &str = "node";

#[cfg(windows)]
const PLATFORM_NAME: &str = "windows";
#[cfg(target_os = "linux")]
const PLATFORM_NAME: &str = "linux";
#[cfg(target_os = "macos")]
const PLATFORM_NAME: &str = "macos";
#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
const PLATFORM_NAME: &str = "unknown";

static RUNTIME_BUNDLE: &[u8] = include_bytes!("../bundle/runtime.bin.gz");
static RUNTIME_HASH: &str = include_str!("../bundle/runtime.sha256");

#[cfg(windows)]
struct JobGuard(windows::Win32::Foundation::HANDLE);

#[cfg(windows)]
unsafe impl Send for JobGuard {}

#[cfg(windows)]
impl Drop for JobGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::Foundation::CloseHandle(self.0);
        }
    }
}

#[cfg(windows)]
fn attach_kill_on_close_job(child: &Child) -> Option<JobGuard> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    unsafe {
        let job = CreateJobObjectW(None, windows::core::PCWSTR::null()).ok()?;
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
        .is_err()
        {
            let _ = windows::Win32::Foundation::CloseHandle(job);
            return None;
        }
        let process_handle = HANDLE(child.as_raw_handle());
        if AssignProcessToJobObject(job, process_handle).is_err() {
            let _ = windows::Win32::Foundation::CloseHandle(job);
            return None;
        }
        Some(JobGuard(job))
    }
}

fn generate_shutdown_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let mut out = String::with_capacity(64);
    for i in 0u64..4 {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(nanos);
        h.write_u32(pid);
        h.write_u64(i);
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

fn request_graceful_shutdown(port: u16, token: &str) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    if write!(
        stream,
        "POST /api/internal/shutdown HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nOrigin: http://127.0.0.1:{}\r\nX-CatHub-Shutdown-Token: {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        port, port, token
    )
    .is_err()
    {
        return false;
    }
    let mut response = String::new();
    let _ = stream.take(1024).read_to_string(&mut response);
    response.starts_with("HTTP/1.1 200 ")
}

struct Backend {
    child: Mutex<Option<Child>>,
    port: u16,
    shutdown_token: String,
    #[cfg(windows)]
    _job: Mutex<Option<JobGuard>>,
}

impl Backend {
    fn new(child: Child, port: u16, shutdown_token: String) -> Self {
        #[cfg(windows)]
        let job = attach_kill_on_close_job(&child);
        Self {
            child: Mutex::new(Some(child)),
            port,
            shutdown_token,
            #[cfg(windows)]
            _job: Mutex::new(job),
        }
    }

    fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                if child.try_wait().ok().flatten().is_none() {
                    if request_graceful_shutdown(self.port, &self.shutdown_token) {
                        let deadline = Instant::now() + Duration::from_millis(3500);
                        while Instant::now() < deadline {
                            if child.try_wait().ok().flatten().is_some() {
                                break;
                            }
                            thread::sleep(Duration::from_millis(50));
                        }
                    }
                    if child.try_wait().ok().flatten().is_none() {
                        #[cfg(unix)]
                        {
                            let _ = Command::new("kill")
                                .args(["-TERM", "--", &format!("-{}", child.id())])
                                .stdin(Stdio::null())
                                .stdout(Stdio::null())
                                .stderr(Stdio::null())
                                .status();
                            thread::sleep(Duration::from_millis(300));
                        }
                        if child.try_wait().ok().flatten().is_none() {
                            #[cfg(unix)]
                            {
                                let _ = Command::new("kill")
                                    .args(["-KILL", "--", &format!("-{}", child.id())])
                                    .stdin(Stdio::null())
                                    .stdout(Stdio::null())
                                    .stderr(Stdio::null())
                                    .status();
                            }
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                }
            }
        }
        #[cfg(windows)]
        if let Ok(mut job) = self._job.lock() {
            job.take();
        }
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        self.stop();
    }
}

fn app_base_dir() -> PathBuf {
    #[cfg(windows)]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return PathBuf::from(local_app_data).join("CatHub");
        }
    }
    #[cfg(target_os = "macos")]
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("CatHub");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(xdg_data) = std::env::var("XDG_DATA_HOME") {
            if !xdg_data.trim().is_empty() {
                return PathBuf::from(xdg_data).join("CatHub");
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            if !home.trim().is_empty() {
                return PathBuf::from(home)
                    .join(".local")
                    .join("share")
                    .join("CatHub");
            }
        }
    }
    std::env::temp_dir().join("CatHub")
}

fn resolve_log_file(data_dir: &Path) -> PathBuf {
    if let Ok(custom) = std::env::var("CATHUB_LOG_FILE") {
        if !custom.trim().is_empty() {
            return PathBuf::from(custom);
        }
    }
    data_dir.join("logs").join("cathub-debug.log")
}

fn epoch_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn append_desktop_log(log_file: &Path, level: &str, message: &str) {
    if let Some(parent) = log_file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(log_file) {
        let _ = writeln!(
            file,
            "[epoch:{}] [{}] [desktop.tauri] {}",
            epoch_secs(),
            level,
            message
        );
    }
}

fn log_error_in(data_dir: Option<&Path>, message: &str) {
    let dir = app_base_dir();
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("cathub-desktop-error.log");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "[epoch:{}] {}", epoch_secs(), message);
    }
    let resolved_data = data_dir
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| dir.join("data"));
    let debug_log = resolve_log_file(&resolved_data);
    append_desktop_log(&debug_log, "ERROR", message);
}

fn log_error(message: &str) {
    log_error_in(None, message);
}

fn read_log_tail(path: &Path, max_lines: usize, max_bytes: usize) -> String {
    let Ok(bytes) = fs::read(path) else {
        return String::new();
    };
    let slice = if bytes.len() > max_bytes {
        &bytes[bytes.len() - max_bytes..]
    } else {
        &bytes[..]
    };
    let text = String::from_utf8_lossy(slice);
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.trim().is_empty())
        .collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].join("\n")
}

#[cfg(windows)]
fn show_fatal_error_dialog(message: &str) {
    if std::env::var("CATHUB_NO_ERROR_DIALOG").ok().as_deref() == Some("1") {
        return;
    }
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

    let log_path = app_base_dir().join("cathub-desktop-error.log");
    let full = format!(
        "Não foi possível iniciar o CatHub.\n\n{}\n\nLog de diagnóstico:\n{}",
        message,
        log_path.display()
    );
    let title: Vec<u16> = OsStr::new("CatHub — Erro ao iniciar")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let body: Vec<u16> = OsStr::new(&full)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = MessageBoxW(
            None,
            PCWSTR::from_raw(body.as_ptr()),
            PCWSTR::from_raw(title.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(windows))]
fn show_fatal_error_dialog(message: &str) {
    eprintln!("CatHub — Erro ao iniciar: {}", message);
}

fn safe_relative_path(raw: &str) -> Result<PathBuf, String> {
    let rel = Path::new(raw);
    let mut clean = PathBuf::new();
    for component in rel.components() {
        match component {
            Component::Normal(part) => clean.push(part),
            _ => return Err(format!("Caminho inválido no pacote embutido: {}", raw)),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Caminho vazio no pacote embutido".to_string());
    }
    Ok(clean)
}

fn unpack_bundle(dest: &Path) -> Result<(), String> {
    let mut decoder = GzDecoder::new(RUNTIME_BUNDLE);
    let mut magic = [0u8; 8];
    decoder
        .read_exact(&mut magic)
        .map_err(|e| format!("Falha ao ler cabeçalho do pacote: {}", e))?;
    if &magic != b"CATHUB1\0" {
        return Err("Formato de pacote interno inválido".to_string());
    }
    let mut len_buf = [0u8; 4];
    let mut size_buf = [0u8; 8];
    loop {
        decoder
            .read_exact(&mut len_buf)
            .map_err(|e| format!("Erro ao ler entrada do pacote: {}", e))?;
        let path_len = u32::from_le_bytes(len_buf) as usize;
        if path_len == 0 {
            break;
        }
        let mut path_bytes = vec![0u8; path_len];
        decoder
            .read_exact(&mut path_bytes)
            .map_err(|e| format!("Erro ao ler nome do arquivo: {}", e))?;
        let raw_path =
            String::from_utf8(path_bytes).map_err(|e| format!("Nome UTF-8 inválido: {}", e))?;
        let rel = safe_relative_path(&raw_path)?;
        decoder
            .read_exact(&mut size_buf)
            .map_err(|e| format!("Erro ao ler tamanho do arquivo: {}", e))?;
        let data_len = u64::from_le_bytes(size_buf);
        let full_path = dest.join(rel);
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Falha ao criar pasta {:?}: {}", parent, e))?;
        }
        let mut out = File::create(&full_path)
            .map_err(|e| format!("Falha ao criar arquivo {:?}: {}", full_path, e))?;
        let mut limited = (&mut decoder).take(data_len);
        io::copy(&mut limited, &mut out)
            .map_err(|e| format!("Falha ao extrair {:?}: {}", full_path, e))?;
        #[cfg(unix)]
        if raw_path == NODE_BIN {
            let perms = fs::Permissions::from_mode(0o755);
            fs::set_permissions(&full_path, perms).map_err(|e| {
                format!(
                    "Falha ao definir permissão de execução em {:?}: {}",
                    full_path, e
                )
            })?;
        }
    }
    Ok(())
}

#[derive(Default, Clone)]
struct PathsConfig {
    data_dir: Option<PathBuf>,
    upload_dir: Option<PathBuf>,
    runtime_dir: Option<PathBuf>,
    tailscale_ip: Option<String>,
    portal_url: Option<String>,
}

fn parse_paths_ini(content: &str) -> PathsConfig {
    let mut cfg = PathsConfig::default();
    for raw_line in content.lines() {
        let line = raw_line.trim().trim_start_matches('\u{feff}');
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim().to_ascii_uppercase();
        let val = v.trim();
        if val.is_empty() {
            continue;
        }
        match key.as_str() {
            "DATA_DIR" => cfg.data_dir = Some(PathBuf::from(val)),
            "UPLOAD_DIR" => cfg.upload_dir = Some(PathBuf::from(val)),
            "RUNTIME_DIR" => cfg.runtime_dir = Some(PathBuf::from(val)),
            "TAILSCALE_IP" => cfg.tailscale_ip = Some(val.to_string()),
            "PORTAL_URL" => cfg.portal_url = Some(val.to_string()),
            _ => {}
        }
    }
    cfg
}

fn load_paths_config() -> PathsConfig {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("cathub-paths.ini"));
        }
    }
    candidates.push(app_base_dir().join("cathub-paths.ini"));

    for path in candidates {
        if path.is_file() {
            if let Ok(content) = fs::read_to_string(&path) {
                return parse_paths_ini(&content);
            }
        }
    }
    PathsConfig::default()
}

fn runtime_is_ready(dir: &Path) -> bool {
    dir.join(".ready").is_file()
        && dir.join(NODE_BIN).is_file()
        && dir.join("server/dist/index.js").is_file()
        && dir.join("web/dist/index.html").is_file()
}

fn remove_dir_all_with_retry(path: &Path, attempts: usize) -> io::Result<()> {
    let mut last_err = None;
    for attempt in 0..attempts {
        match fs::remove_dir_all(path) {
            Ok(()) => return Ok(()),
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                if attempt + 1 < attempts {
                    thread::sleep(Duration::from_millis(120 + (attempt as u64) * 80));
                }
            }
        }
    }
    Err(last_err.unwrap_or_else(|| io::Error::other("Falha ao remover diretório")))
}

fn rename_dir_with_retry(from: &Path, to: &Path, attempts: usize) -> io::Result<()> {
    let mut last_err = None;
    for attempt in 0..attempts {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(err) => {
                let retryable = matches!(
                    err.kind(),
                    io::ErrorKind::PermissionDenied | io::ErrorKind::AlreadyExists
                ) || matches!(err.raw_os_error(), Some(5) | Some(32) | Some(33) | Some(183));
                last_err = Some(err);
                if !retryable || attempt + 1 >= attempts {
                    break;
                }
                let backoff = (100 + (attempt as u64) * 50).min(450);
                thread::sleep(Duration::from_millis(backoff));
            }
        }
    }
    Err(last_err.unwrap_or_else(|| io::Error::other("Falha ao renomear diretório")))
}

fn prune_old_runtimes(runtimes_dir: &Path, active_target: &Path) {
    let now = std::time::SystemTime::now();
    let stale_temp_age = Duration::from_secs(600);
    if let Ok(entries) = fs::read_dir(runtimes_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path == active_target || !path.is_dir() {
                continue;
            }
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            // Never delete an active/recent staging or fallback directory belonging to another process.
            if name_str.contains(".tmp-") || name_str.contains(".old-") {
                let is_stale = fs::metadata(&path)
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|modified| now.duration_since(modified).ok())
                    .map(|age| age >= stale_temp_age)
                    .unwrap_or(false);
                if !is_stale {
                    continue;
                }
            }
            let _ = fs::remove_dir_all(path);
        }
    }
}

fn ensure_embedded_runtime(paths_cfg: &PathsConfig) -> Result<PathBuf, String> {
    let hash = RUNTIME_HASH.trim();
    let runtimes_dir = paths_cfg
        .runtime_dir
        .clone()
        .unwrap_or_else(|| app_base_dir().join("runtime"));
    fs::create_dir_all(&runtimes_dir)
        .map_err(|e| format!("Falha ao criar diretório de runtime: {}", e))?;
    let target = runtimes_dir.join(hash);
    if runtime_is_ready(&target) {
        return Ok(target);
    }

    // Serialize extraction/activation/pruning across concurrent CatHub instances
    // so one process never deletes another process's staging folder or races on rename.
    let lock_path = runtimes_dir.join(".runtime.lock");
    let lock_file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(&lock_path)
        .map_err(|e| format!("Falha ao abrir lock do runtime: {}", e))?;
    lock_file
        .lock()
        .map_err(|e| format!("Falha ao sincronizar extração do runtime: {}", e))?;

    // Re-check after acquiring the cross-process lock: another instance may have finished extracting.
    if runtime_is_ready(&target) {
        return Ok(target);
    }

    let staging = runtimes_dir.join(format!("{}.tmp-{}", hash, std::process::id()));
    let _ = remove_dir_all_with_retry(&staging, 4);
    fs::create_dir_all(&staging)
        .map_err(|e| format!("Falha ao criar staging do runtime: {}", e))?;
    if let Err(err) = unpack_bundle(&staging) {
        let _ = remove_dir_all_with_retry(&staging, 3);
        return Err(err);
    }
    fs::write(staging.join(".ready"), hash)
        .map_err(|e| format!("Falha ao finalizar extração do runtime: {}", e))?;

    if target.exists() {
        if runtime_is_ready(&target) {
            let _ = remove_dir_all_with_retry(&staging, 3);
            return Ok(target);
        }
        if remove_dir_all_with_retry(&target, 6).is_err() && target.exists() {
            let displaced = runtimes_dir.join(format!("{}.old-{}", hash, std::process::id()));
            let _ = rename_dir_with_retry(&target, &displaced, 6);
        }
    }

    if let Err(err) = rename_dir_with_retry(&staging, &target, 24) {
        if runtime_is_ready(&target) {
            let _ = remove_dir_all_with_retry(&staging, 3);
            return Ok(target);
        }
        // On Windows, real-time antivirus scanners can keep holding a handle on
        // staging/node.exe past the retry window, blocking directory rename with
        // os error 5 even though the extracted runtime in staging is complete and runnable.
        if runtime_is_ready(&staging) {
            log_error(&format!(
                "Aviso: falha ao renomear runtime para {:?} ({}); executando diretamente de {:?}",
                target, err, staging
            ));
            return Ok(staging);
        }
        let _ = remove_dir_all_with_retry(&staging, 3);
        return Err(format!("Falha ao ativar runtime: {}", err));
    }

    prune_old_runtimes(&runtimes_dir, &target);
    Ok(target)
}

fn resolve_data_dir(paths_cfg: &PathsConfig) -> Result<PathBuf, String> {
    if let Ok(custom) = std::env::var("CATHUB_DATA_DIR") {
        if !custom.trim().is_empty() {
            let dir = PathBuf::from(custom);
            fs::create_dir_all(&dir).map_err(|e| format!("Falha ao criar DATA_DIR: {}", e))?;
            return Ok(dir);
        }
    }
    if let Some(configured) = &paths_cfg.data_dir {
        fs::create_dir_all(configured)
            .map_err(|e| format!("Falha ao criar pasta de dados configurada: {}", e))?;
        return Ok(configured.clone());
    }
    // Portable data must be selected explicitly through cathub-paths.ini or
    // CATHUB_DATA_DIR. An unrelated folder beside a download is never imported.
    // Standard desktop data directory: %LOCALAPPDATA%\CatHub\data (always starts clean on fresh install).
    let data_dir = app_base_dir().join("data");
    fs::create_dir_all(&data_dir).map_err(|e| format!("Falha ao criar pasta de dados: {}", e))?;
    Ok(data_dir)
}

const PREFERRED_DESKTOP_PORTS: &[u16] = &[43187, 45187, 47187, 38187];

fn pick_desktop_port() -> io::Result<u16> {
    for &candidate in PREFERRED_DESKTOP_PORTS {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", candidate)) {
            let port = listener.local_addr()?.port();
            drop(listener);
            return Ok(port);
        }
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

fn healthy(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(200)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(300)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(300)));
    if write!(
        stream,
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    )
    .is_err()
    {
        return false;
    }
    let mut response = String::new();
    if stream.take(8192).read_to_string(&mut response).is_err() {
        return false;
    }
    response.starts_with("HTTP/1.1 200 ") && response.contains("LM Study Hub")
}

#[cfg(windows)]
fn launch_update_if_requested() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new("--launch-update")) {
        return;
    }
    let Some(installer) = args.next() else {
        std::process::exit(2)
    };
    // A detached Node child still inherits the desktop Job Object. Explicitly
    // escape it so closing CatHub cannot kill its own installer halfway through.
    let result = Command::new(installer)
        .args(args)
        .creation_flags(0x0100_0000 | CREATE_NO_WINDOW) // CREATE_BREAKAWAY_FROM_JOB
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    match result {
        Ok(_) => std::process::exit(0),
        Err(error) => {
            eprintln!("Falha ao iniciar instalador fora do processo do CatHub: {error}");
            std::process::exit(1);
        }
    }
}

fn main() {
    #[cfg(windows)]
    launch_update_if_requested();
    std::panic::set_hook(Box::new(|info| {
        log_error(&format!("RUST PANIC: {}", info));
    }));

    let app = match tauri::Builder::default()
        .setup(|app| {
            let paths_cfg = load_paths_config();
            let data_dir = resolve_data_dir(&paths_cfg).map_err(|err| {
                log_error(&err);
                err
            })?;
            let mut runtime_dir = ensure_embedded_runtime(&paths_cfg).map_err(|err| {
                log_error_in(Some(&data_dir), &err);
                err
            })?;
            if !runtime_is_ready(&runtime_dir) {
                runtime_dir = ensure_embedded_runtime(&paths_cfg).map_err(|err| {
                    log_error_in(Some(&data_dir), &err);
                    err
                })?;
            }
            let log_file = resolve_log_file(&data_dir);
            append_desktop_log(
                &log_file,
                "INFO",
                &format!(
                    "Iniciando CatHub Desktop | data_dir={:?} | runtime_dir={:?}",
                    data_dir, runtime_dir
                ),
            );
            let port = pick_desktop_port()?;
            let origin = format!("http://127.0.0.1:{}", port);
            let shutdown_token = generate_shutdown_token();

            // Redirect Node stdout/stderr to a separate runtime log so cathub-debug.log
            // stays unlocked on Windows and logger.ts can rotate it cleanly.
            let runtime_log = data_dir.join("logs").join("cathub-runtime.log");
            if let Some(parent) = runtime_log.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(meta) = fs::metadata(&runtime_log) {
                if meta.len() > 5 * 1024 * 1024 {
                    let prev = data_dir.join("logs").join("cathub-runtime.prev.log");
                    let _ = fs::remove_file(&prev);
                    let _ = fs::rename(&runtime_log, &prev);
                }
            }
            let (stdout_cfg, stderr_cfg) = match OpenOptions::new()
                .create(true)
                .append(true)
                .open(&runtime_log)
                .ok()
            {
                Some(file) => match file.try_clone() {
                    Ok(cloned) => (Stdio::from(file), Stdio::from(cloned)),
                    Err(_) => (Stdio::null(), Stdio::from(file)),
                },
                None => (Stdio::null(), Stdio::null()),
            };

            let mut cmd = Command::new(runtime_dir.join(NODE_BIN));
            cmd.arg(runtime_dir.join("server/dist/index.js"))
                .current_dir(&runtime_dir)
                .env("CATSTUDY_MODE", "PERSONAL_LOCAL")
                .env("CATHUB_DESKTOP_RUNTIME", "1")
                .env("CATHUB_PLATFORM", PLATFORM_NAME)
                .env("CATHUB_DESKTOP_EXE", std::env::current_exe()?)
                .env(
                    "CATHUB_RUNTIME_BASE",
                    runtime_dir.parent().unwrap_or(&runtime_dir),
                )
                .env("CATHUB_LOG_FILE", &log_file)
                .env("CATHUB_SHUTDOWN_TOKEN", &shutdown_token)
                .env("HOST", "127.0.0.1")
                .env("PORT", port.to_string())
                .env("PUBLIC_ORIGIN", &origin)
                .env("DATA_DIR", &data_dir)
                .env("NODE_ENV", "production")
                .env(
                    "CATSTUDY_AI_ENDPOINTS",
                    std::env::var("CATSTUDY_AI_ENDPOINTS").unwrap_or_else(|_| {
                        "http://127.0.0.1:11434,http://127.0.0.1:1234,http://127.0.0.1:8080"
                            .to_string()
                    }),
                )
                .stdin(Stdio::null())
                .stdout(stdout_cfg)
                .stderr(stderr_cfg);
            if let Some(upload_dir) = &paths_cfg.upload_dir {
                let _ = fs::create_dir_all(upload_dir);
                cmd.env("UPLOAD_DIR", upload_dir);
            }
            if let Some(ts_ip) = &paths_cfg.tailscale_ip {
                cmd.env("TAILSCALE_IP", ts_ip);
            }
            if let Some(portal_url) = &paths_cfg.portal_url {
                cmd.env("CATHUB_UPDATE_PORTAL_URL", portal_url);
            }
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            #[cfg(unix)]
            cmd.process_group(0);

            let child = cmd.spawn().map_err(|err| {
                let msg = format!(
                    "Falha ao iniciar o servidor embutido ({:?}): {}",
                    runtime_dir.join(NODE_BIN),
                    err
                );
                log_error_in(Some(&data_dir), &msg);
                msg
            })?;
            let backend = Backend::new(child, port, shutdown_token);
            let deadline = Instant::now() + Duration::from_secs(45);
            loop {
                if let Ok(mut guard) = backend.child.lock() {
                    if let Some(child) = guard.as_mut() {
                        if let Some(status) = child.try_wait()? {
                            let tail = read_log_tail(&runtime_log, 16, 2048);
                            let msg = if tail.is_empty() {
                                format!(
                                    "O servidor embutido encerrou durante a inicialização (status: {}).",
                                    status
                                )
                            } else {
                                format!(
                                    "O servidor embutido encerrou durante a inicialização (status: {}).\nÚltimas linhas de cathub-runtime.log:\n{}",
                                    status, tail
                                )
                            };
                            log_error_in(Some(&data_dir), &msg);
                            return Err(msg.into());
                        }
                    }
                }
                if healthy(port) {
                    break;
                }
                if Instant::now() >= deadline {
                    backend.stop();
                    let msg = "Tempo esgotado aguardando o servidor embutido do CatHub.";
                    log_error_in(Some(&data_dir), msg);
                    return Err(msg.into());
                }
                thread::sleep(Duration::from_millis(120));
            }

            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::External(origin.parse()?))
                    .title("CatHub")
                    .inner_size(1366.0, 860.0)
                    .min_inner_size(390.0, 500.0)
                    .center()
                    // Allow native HTML5 Drag & Drop of files and folders from Windows Explorer.
                    .disable_drag_drop_handler()
                    .on_new_window(|url, _| {
                        if matches!(url.scheme(), "http" | "https") {
                            if let Err(error) = open::that_detached(url.as_str()) {
                                log_error(&format!("Falha ao abrir link no navegador: {error}"));
                            }
                        }
                        tauri::webview::NewWindowResponse::Deny
                    })
                    .build()?;
            let handle = app.handle().clone();
            window.on_window_event(move |event| {
                // Stop the backend on Destroyed (and RunEvent::Exit), NOT CloseRequested,
                // so WebView pagehide/beforeunload autosave flush reaches 127.0.0.1 first.
                if matches!(event, WindowEvent::Destroyed) {
                    if let Some(state) = handle.try_state::<Backend>() {
                        state.stop();
                    }
                }
            });
            app.manage(backend);
            Ok(())
        })
        .build(tauri::generate_context!())
    {
        Ok(app) => app,
        Err(err) => {
            let msg = format!("Falha ao inicializar CatHub Desktop: {}", err);
            log_error(&msg);
            show_fatal_error_dialog(&msg);
            std::process::exit(1);
        }
    };

    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(backend) = handle.try_state::<Backend>() {
                backend.stop();
            }
        }
    });
}
