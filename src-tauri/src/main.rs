#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod wasapi_loopback;

use flate2::read::GzDecoder;
use std::{
    fs::{self, File, OpenOptions, TryLockError},
    io::{self, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Component, Path, PathBuf},
    process::{Child, Command, ExitStatus, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

#[cfg(unix)]
use std::os::unix::{
    fs::PermissionsExt,
    process::{CommandExt as UnixCommandExt, ExitStatusExt},
};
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

#[cfg(target_os = "linux")]
use std::sync::atomic::AtomicU32;

#[cfg(target_os = "linux")]
static SIGNAL_SHUTDOWN_REQUESTED: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "linux")]
extern "C" fn handle_termination_signal(_sig: libc::c_int) {
    SIGNAL_SHUTDOWN_REQUESTED.store(true, Ordering::SeqCst);
}

#[cfg(target_os = "linux")]
fn install_linux_signal_handlers() {
    unsafe {
        let handler = handle_termination_signal as *const () as libc::sighandler_t;
        libc::signal(libc::SIGTERM, handler);
        libc::signal(libc::SIGINT, handler);
    }
}

#[cfg(target_os = "linux")]
mod linux_runtime {
    use super::*;

    extern "C" {
        fn gtk_get_major_version() -> u32;
        fn gtk_get_minor_version() -> u32;
        fn gtk_get_micro_version() -> u32;
        fn webkit_get_major_version() -> u32;
        fn webkit_get_minor_version() -> u32;
        fn webkit_get_micro_version() -> u32;
    }

    pub fn gtk_version() -> (u32, u32, u32) {
        unsafe {
            (
                gtk_get_major_version(),
                gtk_get_minor_version(),
                gtk_get_micro_version(),
            )
        }
    }

    pub fn webkit_version() -> (u32, u32, u32) {
        unsafe {
            (
                webkit_get_major_version(),
                webkit_get_minor_version(),
                webkit_get_micro_version(),
            )
        }
    }

    pub fn active_gdk_display_summary() -> String {
        use glib::prelude::ObjectExt;
        if let Some(display) = gdk::Display::default() {
            let type_name = display.type_().name();
            let name = display.name();
            format!("{} ({})", type_name, name)
        } else {
            "none".to_string()
        }
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum GraphicsMode {
        Auto,
        Shm,
        NoDmabuf,
        XWayland,
        Software,
    }

    impl GraphicsMode {
        pub fn parse(raw: &str) -> Option<Self> {
            match raw.trim().to_ascii_lowercase().as_str() {
                "" | "auto" | "native" | "default" => Some(Self::Auto),
                "shm" | "dmabuf-shm" => Some(Self::Shm),
                "no-dmabuf" | "dmabuf-off" => Some(Self::NoDmabuf),
                "xwayland" | "x11" => Some(Self::XWayland),
                "software" | "cpu" => Some(Self::Software),
                _ => None,
            }
        }

        pub fn as_str(&self) -> &'static str {
            match self {
                Self::Auto => "auto",
                Self::Shm => "shm",
                Self::NoDmabuf => "no-dmabuf",
                Self::XWayland => "xwayland",
                Self::Software => "software",
            }
        }
    }

    #[derive(Debug, Clone)]
    pub struct AppliedGraphicsConfig {
        pub requested_mode: String,
        pub effective_mode: GraphicsMode,
        pub effective_render_device: Option<String>,
        pub applied_env: Vec<String>,
        pub warnings: Vec<String>,
    }

    pub fn x11_display_available(display: &str) -> bool {
        let trimmed = display.trim();
        if trimmed.is_empty() {
            return false;
        }
        if let Some(rest) = trimmed.strip_prefix(':') {
            let num_part = rest.split('.').next().unwrap_or("");
            if num_part.is_empty() || !num_part.chars().all(|c| c.is_ascii_digit()) {
                return false;
            }
            return Path::new("/tmp/.X11-unix")
                .join(format!("X{}", num_part))
                .exists();
        }
        true
    }

    pub fn validate_render_device_path(raw: &str) -> Result<String, String> {
        let trimmed = raw.trim();
        if !trimmed.starts_with("/dev/dri/renderD")
            || trimmed.contains("..")
            || trimmed.len() > 64
        {
            return Err(format!(
                "Dispositivo DRM inválido '{}': esperado /dev/dri/renderD*",
                trimmed
            ));
        }
        File::open(trimmed).map_err(|err| {
            format!(
                "Dispositivo DRM '{}' indisponível ou sem permissão de leitura: {}",
                trimmed, err
            )
        })?;
        Ok(trimmed.to_string())
    }

    /// Applies opt-in, reversible Linux graphics fallbacks ONLY after validating runtime support.
    /// Never disables the WebKitGTK sandbox and never uses Electron/Chromium flags.
    pub fn apply_opt_in_graphics_fallback(
        requested_mode_raw: Option<&str>,
        requested_render_device: Option<&str>,
    ) -> AppliedGraphicsConfig {
        let (wk_major, wk_minor, wk_micro) = webkit_version();
        let wk_ge = |maj: u32, min: u32| (wk_major, wk_minor) >= (maj, min);

        let requested_mode = requested_mode_raw
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("auto")
            .to_string();

        let mut warnings = Vec::new();
        let mut applied_env = Vec::new();

        if std::env::var("WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS")
            .ok()
            .as_deref()
            .map(|v| !v.is_empty() && v != "0")
            .unwrap_or(false)
        {
            warnings.push(
                "WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS está definido externamente; o CatHub não desativa o sandbox permanentemente.".to_string(),
            );
        }

        let parsed_mode = match GraphicsMode::parse(&requested_mode) {
            Some(mode) => mode,
            None => {
                warnings.push(format!(
                    "Modo gráfico '{}' não reconhecido (use auto|shm|no-dmabuf|xwayland|software); mantendo 'auto'.",
                    requested_mode
                ));
                GraphicsMode::Auto
            }
        };

        let mut effective_mode = parsed_mode;
        match parsed_mode {
            GraphicsMode::Auto => {}
            GraphicsMode::Shm => {
                if wk_ge(2, 46) {
                    if std::env::var_os("WEBKIT_DMABUF_RENDERER_FORCE_SHM").is_none() {
                        std::env::set_var("WEBKIT_DMABUF_RENDERER_FORCE_SHM", "1");
                        applied_env.push("WEBKIT_DMABUF_RENDERER_FORCE_SHM=1".to_string());
                    }
                } else {
                    warnings.push(format!(
                        "Modo 'shm' exige WebKitGTK >= 2.46 (atual {}.{}.{}); mantendo 'auto'.",
                        wk_major, wk_minor, wk_micro
                    ));
                    effective_mode = GraphicsMode::Auto;
                }
            }
            GraphicsMode::NoDmabuf => {
                if wk_ge(2, 42) {
                    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
                        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
                        applied_env.push("WEBKIT_DISABLE_DMABUF_RENDERER=1".to_string());
                    }
                } else {
                    warnings.push(format!(
                        "Modo 'no-dmabuf' exige WebKitGTK >= 2.42 (atual {}.{}.{}); mantendo 'auto'.",
                        wk_major, wk_minor, wk_micro
                    ));
                    effective_mode = GraphicsMode::Auto;
                }
            }
            GraphicsMode::XWayland => {
                let display = std::env::var("DISPLAY").unwrap_or_default();
                if x11_display_available(&display) {
                    if std::env::var_os("GDK_BACKEND").is_none() {
                        std::env::set_var("GDK_BACKEND", "x11");
                        applied_env.push("GDK_BACKEND=x11".to_string());
                    }
                } else {
                    warnings.push(format!(
                        "Modo 'xwayland' solicitado, mas DISPLAY='{}' está indisponível ou sem socket X11; mantendo 'auto'.",
                        display
                    ));
                    effective_mode = GraphicsMode::Auto;
                }
            }
            GraphicsMode::Software => {
                if wk_ge(2, 42) {
                    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
                        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
                        applied_env.push("WEBKIT_DISABLE_DMABUF_RENDERER=1".to_string());
                    }
                    if wk_ge(2, 46)
                        && std::env::var_os("WEBKIT_SKIA_ENABLE_CPU_RENDERING").is_none()
                    {
                        std::env::set_var("WEBKIT_SKIA_ENABLE_CPU_RENDERING", "1");
                        applied_env.push("WEBKIT_SKIA_ENABLE_CPU_RENDERING=1".to_string());
                    }
                } else {
                    warnings.push(format!(
                        "Modo 'software' exige WebKitGTK >= 2.42 (atual {}.{}.{}); aplicando apenas HardwareAccelerationPolicy::Never.",
                        wk_major, wk_minor, wk_micro
                    ));
                }
            }
        }

        let mut effective_render_device = None;
        if let Some(raw_dev) = requested_render_device.map(str::trim).filter(|s| !s.is_empty()) {
            if !wk_ge(2, 42) {
                warnings.push(format!(
                    "Seleção de render node '{}' exige WebKitGTK >= 2.42 (atual {}.{}.{}).",
                    raw_dev, wk_major, wk_minor, wk_micro
                ));
            } else {
                match validate_render_device_path(raw_dev) {
                    Ok(valid) => {
                        if std::env::var_os("WEBKIT_WEB_RENDER_DEVICE_FILE").is_none() {
                            std::env::set_var("WEBKIT_WEB_RENDER_DEVICE_FILE", &valid);
                            applied_env
                                .push(format!("WEBKIT_WEB_RENDER_DEVICE_FILE={}", valid));
                        }
                        effective_render_device = Some(valid);
                    }
                    Err(err) => warnings.push(err),
                }
            }
        }

        AppliedGraphicsConfig {
            requested_mode,
            effective_mode,
            effective_render_device,
            applied_env,
            warnings,
        }
    }

    pub fn probe_drm_devices() -> (Vec<String>, bool) {
        let mut nodes = Vec::new();
        let mut has_intel = false;
        let mut has_nvidia = false;
        let Ok(entries) = fs::read_dir("/sys/class/drm") else {
            return (nodes, false);
        };
        let mut names: Vec<String> = entries
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| {
                (n.starts_with("card") && !n.contains('-')) || n.starts_with("renderD")
            })
            .collect();
        names.sort();
        for name in names {
            let base = Path::new("/sys/class/drm").join(&name).join("device");
            let vendor = fs::read_to_string(base.join("vendor"))
                .ok()
                .map(|s| s.trim().to_string())
                .unwrap_or_else(|| "?".to_string());
            let device = fs::read_to_string(base.join("device"))
                .ok()
                .map(|s| s.trim().to_string())
                .unwrap_or_else(|| "?".to_string());
            let driver = fs::read_link(base.join("driver"))
                .ok()
                .and_then(|p| p.file_name().map(|f| f.to_string_lossy().to_string()))
                .unwrap_or_else(|| "?".to_string());
            if vendor == "0x8086" {
                has_intel = true;
            }
            if vendor == "0x10de" {
                has_nvidia = true;
            }
            nodes.push(format!("{}(vendor={},device={},driver={})", name, vendor, device, driver));
        }
        (nodes, has_intel && has_nvidia)
    }

    pub fn probe_nvidia_drm_params() -> String {
        let keys = ["modeset", "fbdev"];
        let mut parts = Vec::new();
        for k in keys {
            let p = Path::new("/sys/module/nvidia_drm/parameters").join(k);
            if let Ok(val) = fs::read_to_string(p) {
                parts.push(format!("{}={}", k, val.trim()));
            }
        }
        if parts.is_empty() {
            "not-loaded".to_string()
        } else {
            parts.join(",")
        }
    }

    pub fn env_snapshot() -> String {
        let keys = [
            "XDG_SESSION_TYPE",
            "WAYLAND_DISPLAY",
            "DISPLAY",
            "XDG_CURRENT_DESKTOP",
            "GDK_BACKEND",
            "EGL_PLATFORM",
            "GBM_BACKEND",
            "__GLX_VENDOR_LIBRARY_NAME",
            "WEBKIT_DISABLE_DMABUF_RENDERER",
            "WEBKIT_DMABUF_RENDERER_FORCE_SHM",
            "WEBKIT_DMABUF_RENDERER_DISABLE_GBM",
            "WEBKIT_DISABLE_COMPOSITING_MODE",
            "WEBKIT_SKIA_ENABLE_CPU_RENDERING",
            "WEBKIT_WEB_RENDER_DEVICE_FILE",
            "WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS",
        ];
        let mut parts = Vec::new();
        for k in keys {
            if let Ok(v) = std::env::var(k) {
                if !v.is_empty() {
                    parts.push(format!("{}={}", k, v));
                }
            }
        }
        if std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some() {
            parts.push("HYPRLAND=active".to_string());
        }
        parts.join(" ")
    }

    pub fn read_proc_status_summary(pid: u32) -> String {
        let Ok(status) = fs::read_to_string(format!("/proc/{}/status", pid)) else {
            return format!("pid={}(unavailable)", pid);
        };
        let mut rss = "?";
        let mut threads = "?";
        for line in status.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                rss = rest.trim();
            } else if let Some(rest) = line.strip_prefix("Threads:") {
                threads = rest.trim();
            }
        }
        format!("pid={}(rss={},threads={})", pid, rss, threads)
    }

    pub fn format_process_tree_memory(parent_pid: u32, web_pids: &[u32], gpu_pids: &[u32]) -> String {
        let host = read_proc_status_summary(parent_pid);
        let web: Vec<String> = web_pids.iter().map(|&p| read_proc_status_summary(p)).collect();
        let gpu: Vec<String> = gpu_pids.iter().map(|&p| read_proc_status_summary(p)).collect();
        format!(
            "host=[{}] web=[{}] gpu=[{}]",
            host,
            web.join(","),
            gpu.join(",")
        )
    }

    pub fn collect_webkit_child_pids(parent_pid: u32) -> (Vec<u32>, Vec<u32>, Vec<u32>) {
        let mut web_pids = Vec::new();
        let mut gpu_pids = Vec::new();
        let mut net_pids = Vec::new();
        let Ok(entries) = fs::read_dir("/proc") else {
            return (web_pids, gpu_pids, net_pids);
        };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let Ok(pid) = name.parse::<u32>() else {
                continue;
            };
            let status_path = entry.path().join("status");
            let Ok(status) = fs::read_to_string(status_path) else {
                continue;
            };
            let mut ppid: Option<u32> = None;
            let mut proc_name: Option<&str> = None;
            for line in status.lines() {
                if let Some(rest) = line.strip_prefix("Name:\t") {
                    proc_name = Some(rest.trim());
                } else if let Some(rest) = line.strip_prefix("PPid:\t") {
                    ppid = rest.trim().parse::<u32>().ok();
                }
            }
            if ppid != Some(parent_pid) {
                continue;
            }
            match proc_name.unwrap_or("") {
                n if n.starts_with("WebKitWebProce") => web_pids.push(pid),
                n if n.starts_with("WebKitGPUProce") => gpu_pids.push(pid),
                n if n.starts_with("WebKitNetworkP") => net_pids.push(pid),
                _ => {}
            }
        }
        web_pids.sort();
        gpu_pids.sort();
        net_pids.sort();
        (web_pids, gpu_pids, net_pids)
    }

    pub fn format_runtime_diagnostics(cfg: &AppliedGraphicsConfig, gdk_display: Option<&str>) -> String {
        let (gtk_maj, gtk_min, gtk_mic) = gtk_version();
        let (wk_maj, wk_min, wk_mic) = webkit_version();
        let (drm_nodes, is_hybrid) = probe_drm_devices();
        let nv_params = probe_nvidia_drm_params();
        format!(
            "gtk={}.{}.{} webkit2gtk={}.{}.{} gdk_display={} graphics_mode={}(requested={}) render_device={} applied_env=[{}] hybrid_optimus={} nvidia_drm=[{}] drm=[{}] env=[{}]",
            gtk_maj,
            gtk_min,
            gtk_mic,
            wk_maj,
            wk_min,
            wk_mic,
            gdk_display.unwrap_or("pre-init"),
            cfg.effective_mode.as_str(),
            cfg.requested_mode,
            cfg.effective_render_device.as_deref().unwrap_or("auto"),
            cfg.applied_env.join(","),
            is_hybrid,
            nv_params,
            drm_nodes.join(","),
            env_snapshot()
        )
    }

    pub fn focus_existing_window() {
        if std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some() {
            let _ = Command::new("hyprctl")
                .args([
                    "dispatch",
                    "focuswindow",
                    "class:^(CatHub|com\\.cathub\\.desktop)$",
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
            return;
        }
        if std::env::var("DISPLAY")
            .ok()
            .map(|d| !d.trim().is_empty())
            .unwrap_or(false)
        {
            if let Ok(output) = Command::new("xdotool")
                .args(["search", "--class", "CatHub"])
                .stdin(Stdio::null())
                .stderr(Stdio::null())
                .output()
            {
                if let Some(wid) = String::from_utf8_lossy(&output.stdout).lines().next() {
                    let wid = wid.trim();
                    if !wid.is_empty() {
                        let _ = Command::new("xdotool")
                            .args(["windowactivate", wid])
                            .stdin(Stdio::null())
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .status();
                    }
                }
            }
        }
    }
}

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

fn format_exit_status(status: ExitStatus) -> String {
    #[cfg(unix)]
    if let Some(sig) = status.signal() {
        return format!("signal={}", sig);
    }
    match status.code() {
        Some(code) => format!("code={}", code),
        None => format!("{}", status),
    }
}

fn request_graceful_shutdown(port: u16, token: &str) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(500)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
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
    let _ = stream.take(2048).read_to_string(&mut response);
    response.starts_with("HTTP/1.1 200 ")
}

#[derive(Debug, Default, PartialEq, Eq)]
struct ShutdownStatus {
    ack_received: bool,
    ack_ok: bool,
    active_writes: u64,
}

fn extract_json_u64(body: &str, key: &str) -> Option<u64> {
    let pattern = format!("\"{}\":", key);
    let idx = body.find(&pattern)?;
    let rest = body[idx + pattern.len()..].trim_start();
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse::<u64>().ok()
}

fn parse_shutdown_status_json(body: &str) -> Option<ShutdownStatus> {
    if !body.contains("\"ok\":true") {
        return None;
    }
    let active_writes = extract_json_u64(body, "activeWrites").unwrap_or(0);
    let ack_received = match body.find("\"ack\":") {
        Some(idx) => {
            let rest = body[idx + 6..].trim_start();
            !rest.starts_with("null")
        }
        None => false,
    };
    let ack_ok = if ack_received {
        body.find("\"ack\":")
            .map(|idx| body[idx..].contains("\"ok\":true"))
            .unwrap_or(false)
    } else {
        false
    };
    Some(ShutdownStatus {
        ack_received,
        ack_ok,
        active_writes,
    })
}

fn query_shutdown_status(port: u16, token: &str, flush_id: &str) -> Option<ShutdownStatus> {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(300)));
    let path = if flush_id.is_empty() {
        "/api/internal/shutdown-status".to_string()
    } else {
        format!("/api/internal/shutdown-status?flushId={}", flush_id)
    };
    write!(
        stream,
        "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nX-CatHub-Shutdown-Token: {}\r\nConnection: close\r\n\r\n",
        path, port, token
    )
    .ok()?;
    let mut response = String::new();
    stream.take(4096).read_to_string(&mut response).ok()?;
    if !response.starts_with("HTTP/1.1 200 ") {
        return None;
    }
    let body = response.split("\r\n\r\n").nth(1)?;
    parse_shutdown_status_json(body)
}

struct Backend {
    child: Mutex<Option<Child>>,
    pid: u32,
    port: u16,
    shutdown_token: String,
    log_file: PathBuf,
    shutting_down: AtomicBool,
    #[cfg(windows)]
    _job: Mutex<Option<JobGuard>>,
}

impl Backend {
    fn new(child: Child, port: u16, shutdown_token: String, log_file: PathBuf) -> Self {
        let pid = child.id();
        #[cfg(windows)]
        let job = attach_kill_on_close_job(&child);
        Self {
            child: Mutex::new(Some(child)),
            pid,
            port,
            shutdown_token,
            log_file,
            shutting_down: AtomicBool::new(false),
            #[cfg(windows)]
            _job: Mutex::new(job),
        }
    }

    fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }

    fn stop(&self) {
        self.shutting_down.store(true, Ordering::SeqCst);
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                if let Ok(Some(status)) = child.try_wait() {
                    append_scoped_log(
                        &self.log_file,
                        "INFO",
                        "desktop.node",
                        &format!(
                            "Backend Node já encerrado antes de stop() (pid={}, {})",
                            self.pid,
                            format_exit_status(status)
                        ),
                    );
                } else {
                    let mut exited: Option<ExitStatus> = None;
                    if request_graceful_shutdown(self.port, &self.shutdown_token) {
                        let deadline = Instant::now() + Duration::from_millis(6000);
                        while Instant::now() < deadline {
                            if let Ok(Some(status)) = child.try_wait() {
                                exited = Some(status);
                                break;
                            }
                            thread::sleep(Duration::from_millis(50));
                        }
                    } else {
                        append_scoped_log(
                            &self.log_file,
                            "WARN",
                            "desktop.node",
                            &format!(
                                "Falha ao solicitar /api/internal/shutdown na porta {}; recorrendo a sinal ordenado",
                                self.port
                            ),
                        );
                    }
                    if exited.is_none() {
                        #[cfg(unix)]
                        {
                            let _ = Command::new("kill")
                                .args(["-TERM", "--", &format!("-{}", child.id())])
                                .stdin(Stdio::null())
                                .stdout(Stdio::null())
                                .stderr(Stdio::null())
                                .status();
                            let term_deadline = Instant::now() + Duration::from_millis(2000);
                            while Instant::now() < term_deadline {
                                if let Ok(Some(status)) = child.try_wait() {
                                    exited = Some(status);
                                    break;
                                }
                                thread::sleep(Duration::from_millis(50));
                            }
                        }
                        if exited.is_none() {
                            append_scoped_log(
                                &self.log_file,
                                "WARN",
                                "desktop.node",
                                &format!(
                                    "Backend Node não respondeu ao encerramento ordenado (pid={}); forçando encerramento",
                                    self.pid
                                ),
                            );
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
                            exited = child.wait().ok();
                        }
                    }
                    if let Some(status) = exited {
                        append_scoped_log(
                            &self.log_file,
                            "INFO",
                            "desktop.node",
                            &format!(
                                "Backend Node encerrado (pid={}, {})",
                                self.pid,
                                format_exit_status(status)
                            ),
                        );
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

struct InstanceLock {
    _file: File,
    meta_path: PathBuf,
}

impl InstanceLock {
    fn write_meta(&self, port: u16, origin: &str) {
        let payload = format!(
            "{{\"pid\":{},\"port\":{},\"origin\":\"{}\",\"startedAt\":{}}}\n",
            std::process::id(),
            port,
            origin,
            epoch_secs()
        );
        let _ = fs::write(&self.meta_path, payload);
    }
}

impl Drop for InstanceLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.meta_path);
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
struct ExistingInstanceMeta {
    pid: Option<u32>,
    port: Option<u16>,
}

fn parse_instance_meta_json(content: &str) -> ExistingInstanceMeta {
    ExistingInstanceMeta {
        pid: extract_json_u64(content, "pid").and_then(|v| u32::try_from(v).ok()),
        port: extract_json_u64(content, "port").and_then(|v| u16::try_from(v).ok()),
    }
}

enum InstanceAcquireResult {
    Acquired(InstanceLock),
    AlreadyRunning(ExistingInstanceMeta),
}

fn acquire_instance_lock(data_dir: &Path) -> Result<InstanceAcquireResult, String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("Falha ao preparar pasta de dados {:?}: {}", data_dir, e))?;
    let lock_path = data_dir.join(".cathub-instance.lock");
    let meta_path = data_dir.join(".cathub-instance.json");
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(&lock_path)
        .map_err(|e| format!("Falha ao abrir lock de instância {:?}: {}", lock_path, e))?;

    for attempt in 0..6 {
        match file.try_lock() {
            Ok(()) => {
                return Ok(InstanceAcquireResult::Acquired(InstanceLock {
                    _file: file,
                    meta_path,
                }));
            }
            Err(TryLockError::WouldBlock) => {
                if attempt < 5 {
                    thread::sleep(Duration::from_millis(120));
                    continue;
                }
                let meta = fs::read_to_string(&meta_path)
                    .ok()
                    .map(|c| parse_instance_meta_json(&c))
                    .unwrap_or_default();
                return Ok(InstanceAcquireResult::AlreadyRunning(meta));
            }
            Err(TryLockError::Error(err)) => {
                return Err(format!("Falha ao adquirir lock de instância: {}", err));
            }
        }
    }
    Ok(InstanceAcquireResult::AlreadyRunning(
        ExistingInstanceMeta::default(),
    ))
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

fn append_scoped_log(log_file: &Path, level: &str, scope: &str, message: &str) {
    if let Some(parent) = log_file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let clean = message.replace(['\r', '\n'], " | ");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(log_file) {
        let _ = writeln!(
            file,
            "[epoch:{}] [{}] [{}] {}",
            epoch_secs(),
            level,
            scope,
            clean
        );
    }
}

fn log_scoped_error_in(data_dir: Option<&Path>, scope: &str, message: &str) {
    let dir = app_base_dir();
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("cathub-desktop-error.log");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "[epoch:{}] [{}] {}", epoch_secs(), scope, message);
    }
    let resolved_data = data_dir
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| dir.join("data"));
    let debug_log = resolve_log_file(&resolved_data);
    append_scoped_log(&debug_log, "ERROR", scope, message);
}

fn log_error_in(data_dir: Option<&Path>, message: &str) {
    log_scoped_error_in(data_dir, "desktop.rust", message);
}

fn log_error(message: &str) {
    log_scoped_error_in(None, "desktop.rust", message);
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

#[derive(Default, Clone, Debug, PartialEq, Eq)]
struct PathsConfig {
    data_dir: Option<PathBuf>,
    upload_dir: Option<PathBuf>,
    runtime_dir: Option<PathBuf>,
    tailscale_ip: Option<String>,
    portal_url: Option<String>,
    linux_graphics_mode: Option<String>,
    linux_render_device: Option<String>,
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
            "LINUX_GRAPHICS_MODE" => cfg.linux_graphics_mode = Some(val.to_string()),
            "LINUX_RENDER_DEVICE" => cfg.linux_render_device = Some(val.to_string()),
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

#[derive(Default, Clone, Debug, PartialEq, Eq)]
struct CliOptions {
    graphics_mode: Option<String>,
    render_device: Option<String>,
    print_diagnostics: bool,
}

fn parse_cli_options<I, S>(args: I) -> CliOptions
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut opts = CliOptions::default();
    let mut iter = args.into_iter();
    while let Some(raw) = iter.next() {
        let arg = raw.as_ref();
        if arg == "--diagnostics" || arg == "--print-diagnostics" {
            opts.print_diagnostics = true;
        } else if let Some(val) = arg.strip_prefix("--graphics-mode=") {
            opts.graphics_mode = Some(val.to_string());
        } else if arg == "--graphics-mode" {
            if let Some(val) = iter.next() {
                opts.graphics_mode = Some(val.as_ref().to_string());
            }
        } else if let Some(val) = arg.strip_prefix("--render-device=") {
            opts.render_device = Some(val.to_string());
        } else if arg == "--render-device" {
            if let Some(val) = iter.next() {
                opts.render_device = Some(val.as_ref().to_string());
            }
        }
    }
    opts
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
    let data_dir = app_base_dir().join("data");
    fs::create_dir_all(&data_dir).map_err(|e| format!("Falha ao criar pasta de dados: {}", e))?;
    Ok(data_dir)
}

const PREFERRED_DESKTOP_PORTS: &[u16] = &[43187, 45187, 47187, 38187];

fn pick_desktop_port(log_file: &Path, excluded: &[u16]) -> io::Result<u16> {
    for &candidate in PREFERRED_DESKTOP_PORTS {
        if excluded.contains(&candidate) {
            continue;
        }
        match TcpListener::bind(("127.0.0.1", candidate)) {
            Ok(listener) => {
                let port = listener.local_addr()?.port();
                drop(listener);
                return Ok(port);
            }
            Err(err) => {
                let reason = if healthy(candidate) {
                    "outra instância CatHub em perfil diferente"
                } else {
                    "outro serviço local"
                };
                append_scoped_log(
                    log_file,
                    "WARN",
                    "desktop.rust",
                    &format!(
                        "Porta preferencial {} ocupada ({}; {}); selecionando porta alternativa sem perda de dados",
                        candidate, reason, err
                    ),
                );
            }
        }
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    drop(listener);
    append_scoped_log(
        log_file,
        "INFO",
        "desktop.rust",
        &format!("Selecionada porta efêmera livre 127.0.0.1:{}", port),
    );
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

fn coordinate_orderly_shutdown(
    handle: &tauri::AppHandle,
    window: &WebviewWindow,
    allow_close: &Arc<AtomicBool>,
    web_process_crashed: &Arc<AtomicBool>,
    log_file: &Path,
    port: u16,
    shutdown_token: &str,
) {
    append_scoped_log(
        log_file,
        "INFO",
        "desktop.rust",
        &format!(
            "Fechamento ordenado iniciado; confirmando persistência local antes de encerrar backend (port={})",
            port
        ),
    );

    if !web_process_crashed.load(Ordering::SeqCst) {
        let flush_id = format!("flush_{}", &generate_shutdown_token()[..24]);
        let script = format!(
            "(function(id){{if(typeof window.__cathubPrepareShutdown==='function'){{window.__cathubPrepareShutdown(id);}}else{{fetch('/api/internal/flush-ack',{{method:'POST',headers:{{'content-type':'application/json'}},credentials:'same-origin',keepalive:true,body:JSON.stringify({{flushId:id,ok:true,unsavedCount:0,draftsPersisted:true,reason:'no-hook'}})}}).catch(function(){{}});}}}})('{}');",
            flush_id
        );
        if let Err(err) = window.eval(&script) {
            append_scoped_log(
                log_file,
                "WARN",
                "desktop.rust",
                &format!(
                    "Falha ao acionar flush na WebView ({}); aguardando drenagem direta do backend",
                    err
                ),
            );
        } else {
            let deadline = Instant::now() + Duration::from_millis(4500);
            let mut last_status: Option<ShutdownStatus> = None;
            while Instant::now() < deadline {
                if web_process_crashed.load(Ordering::SeqCst) {
                    break;
                }
                if let Some(status) = query_shutdown_status(port, shutdown_token, &flush_id) {
                    let done = status.ack_received && status.active_writes == 0;
                    last_status = Some(status);
                    if done {
                        break;
                    }
                }
                thread::sleep(Duration::from_millis(60));
            }
            match last_status {
                Some(status) if status.ack_received && status.ack_ok && status.active_writes == 0 => {
                    append_scoped_log(
                        log_file,
                        "INFO",
                        "desktop.rust",
                        "Persistência local confirmada pela interface e backend (activeWrites=0)",
                    );
                }
                Some(status) => {
                    append_scoped_log(
                        log_file,
                        "WARN",
                        "desktop.rust",
                        &format!(
                            "Encerramento prosseguindo após aguardar persistência (ack_received={}, ack_ok={}, active_writes={})",
                            status.ack_received, status.ack_ok, status.active_writes
                        ),
                    );
                }
                None => {
                    append_scoped_log(
                        log_file,
                        "WARN",
                        "desktop.rust",
                        "Sem resposta de shutdown-status dentro do prazo; prosseguindo com encerramento ordenado do backend",
                    );
                }
            }
        }
    } else {
        append_scoped_log(
            log_file,
            "WARN",
            "desktop.rust",
            "WebKitWebProcess indisponível no encerramento; aguardando apenas drenagem de gravações em curso no backend",
        );
        let deadline = Instant::now() + Duration::from_millis(1500);
        while Instant::now() < deadline {
            if let Some(status) = query_shutdown_status(port, shutdown_token, "") {
                if status.active_writes == 0 {
                    break;
                }
            } else {
                break;
            }
            thread::sleep(Duration::from_millis(60));
        }
    }

    allow_close.store(true, Ordering::SeqCst);
    let _ = window.destroy();
    if let Some(backend) = handle.try_state::<Backend>() {
        backend.stop();
    }
    handle.exit(0);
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
    wasapi_loopback::handle_cli_if_requested();

    #[cfg(windows)]
    launch_update_if_requested();

    let paths_cfg = load_paths_config();
    let cli_opts = parse_cli_options(std::env::args().skip(1));

    #[cfg(target_os = "linux")]
    let linux_graphics = {
        let mode_env = std::env::var("CATHUB_LINUX_GRAPHICS_MODE").ok();
        let mode_req = cli_opts
            .graphics_mode
            .as_deref()
            .or(mode_env.as_deref())
            .or(paths_cfg.linux_graphics_mode.as_deref());
        let dev_env = std::env::var("CATHUB_LINUX_RENDER_DEVICE").ok();
        let dev_req = cli_opts
            .render_device
            .as_deref()
            .or(dev_env.as_deref())
            .or(paths_cfg.linux_render_device.as_deref());
        let applied = linux_runtime::apply_opt_in_graphics_fallback(mode_req, dev_req);
        if cli_opts.print_diagnostics
            || std::env::var("CATHUB_PRINT_DIAGNOSTICS").ok().as_deref() == Some("1")
        {
            println!(
                "CatHub Linux Desktop Diagnostics\n{}",
                linux_runtime::format_runtime_diagnostics(&applied, None)
            );
            for w in &applied.warnings {
                println!("WARN: {}", w);
            }
            if cli_opts.print_diagnostics {
                std::process::exit(0);
            }
        }
        install_linux_signal_handlers();
        applied
    };

    #[cfg(not(target_os = "linux"))]
    if cli_opts.print_diagnostics {
        println!("CatHub Desktop Diagnostics | platform={}", PLATFORM_NAME);
        std::process::exit(0);
    }

    std::panic::set_hook(Box::new(|info| {
        let thread_name = thread::current()
            .name()
            .unwrap_or("unnamed")
            .to_string();
        log_scoped_error_in(
            None,
            "desktop.rust",
            &format!("RUST PANIC (thread={}): {}", thread_name, info),
        );
    }));

    let data_dir = match resolve_data_dir(&paths_cfg) {
        Ok(dir) => dir,
        Err(err) => {
            log_error(&err);
            show_fatal_error_dialog(&err);
            std::process::exit(1);
        }
    };
    let log_file = resolve_log_file(&data_dir);

    let instance_lock = match acquire_instance_lock(&data_dir) {
        Ok(InstanceAcquireResult::Acquired(lock)) => lock,
        Ok(InstanceAcquireResult::AlreadyRunning(meta)) => {
            let port_healthy = meta.port.map(healthy).unwrap_or(false);
            append_scoped_log(
                &log_file,
                "WARN",
                "desktop.rust",
                &format!(
                    "Instância duplicada detectada para data_dir={:?} (existing_pid={:?}, existing_port={:?}, healthy={}); encerrando nova instância sem tocar nos dados",
                    data_dir, meta.pid, meta.port, port_healthy
                ),
            );
            #[cfg(target_os = "linux")]
            linux_runtime::focus_existing_window();
            eprintln!(
                "CatHub já está em execução para {:?} (pid={:?}, porta={:?}). Encerrando instância duplicada sem alterar dados.",
                data_dir, meta.pid, meta.port
            );
            std::process::exit(0);
        }
        Err(err) => {
            log_error_in(Some(&data_dir), &err);
            show_fatal_error_dialog(&err);
            std::process::exit(1);
        }
    };

    let instance_lock_slot = Mutex::new(Some(instance_lock));
    let paths_cfg_for_setup = paths_cfg.clone();
    let data_dir_for_setup = data_dir.clone();
    let log_file_for_setup = log_file.clone();
    #[cfg(target_os = "linux")]
    let linux_graphics_for_setup = linux_graphics.clone();

    let app = match tauri::Builder::default()
        .setup(move |app| {
            let paths_cfg = paths_cfg_for_setup;
            let data_dir = data_dir_for_setup;
            let log_file = log_file_for_setup;
            let instance_lock = instance_lock_slot
                .lock()
                .ok()
                .and_then(|mut guard| guard.take())
                .ok_or("Lock de instância indisponível")?;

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

            append_scoped_log(
                &log_file,
                "INFO",
                "desktop.rust",
                &format!(
                    "Iniciando CatHub Desktop | pid={} | platform={} | data_dir={:?} | runtime_dir={:?}",
                    std::process::id(),
                    PLATFORM_NAME,
                    data_dir,
                    runtime_dir
                ),
            );
            #[cfg(target_os = "linux")]
            {
                let gdk_display = linux_runtime::active_gdk_display_summary();
                append_scoped_log(
                    &log_file,
                    "INFO",
                    "desktop.rust",
                    &format!(
                        "Runtime GTK/WebKitGTK Linux | {}",
                        linux_runtime::format_runtime_diagnostics(
                            &linux_graphics_for_setup,
                            Some(&gdk_display)
                        )
                    ),
                );
                for warning in &linux_graphics_for_setup.warnings {
                    append_scoped_log(&log_file, "WARN", "desktop.rust", warning);
                }
            }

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

            let shutdown_token = generate_shutdown_token();
            let mut excluded_ports: Vec<u16> = Vec::new();
            let (backend, port, origin) = loop {
                let port = pick_desktop_port(&log_file, &excluded_ports)?;
                let origin = format!("http://127.0.0.1:{}", port);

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
                    log_scoped_error_in(Some(&data_dir), "desktop.node", &msg);
                    msg
                })?;
                let node_pid = child.id();
                append_scoped_log(
                    &log_file,
                    "INFO",
                    "desktop.node",
                    &format!(
                        "Backend Node iniciado (pid={}, origin={})",
                        node_pid, origin
                    ),
                );
                let backend = Backend::new(child, port, shutdown_token.clone(), log_file.clone());
                let deadline = Instant::now() + Duration::from_secs(45);
                let mut retry_port_conflict = false;
                loop {
                    if let Ok(mut guard) = backend.child.lock() {
                        if let Some(child) = guard.as_mut() {
                            if let Some(status) = child.try_wait()? {
                                let tail = read_log_tail(&runtime_log, 16, 2048);
                                if tail.contains("EADDRINUSE") && excluded_ports.len() < 3 {
                                    excluded_ports.push(port);
                                    append_scoped_log(
                                        &log_file,
                                        "WARN",
                                        "desktop.node",
                                        &format!(
                                            "Conflito EADDRINUSE na porta {} durante inicialização; tentando nova porta livre",
                                            port
                                        ),
                                    );
                                    retry_port_conflict = true;
                                    break;
                                }
                                let msg = if tail.is_empty() {
                                    format!(
                                        "O servidor embutido encerrou durante a inicialização ({}).",
                                        format_exit_status(status)
                                    )
                                } else {
                                    format!(
                                        "O servidor embutido encerrou durante a inicialização ({}).\nÚltimas linhas de cathub-runtime.log:\n{}",
                                        format_exit_status(status),
                                        tail
                                    )
                                };
                                log_scoped_error_in(Some(&data_dir), "desktop.node", &msg);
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
                        log_scoped_error_in(Some(&data_dir), "desktop.node", msg);
                        return Err(msg.into());
                    }
                    thread::sleep(Duration::from_millis(120));
                }
                if !retry_port_conflict {
                    break (backend, port, origin);
                }
            };

            instance_lock.write_meta(port, &origin);
            append_scoped_log(
                &log_file,
                "INFO",
                "desktop.node",
                &format!(
                    "Backend Node saudável e pronto (pid={}, origin={})",
                    backend.pid, origin
                ),
            );

            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::External(origin.parse()?))
                    .title("CatHub")
                    .inner_size(1366.0, 860.0)
                    .min_inner_size(390.0, 500.0)
                    .center()
                    // Allow native HTML5 Drag & Drop of files and folders from the desktop file manager.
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

            let web_process_crashed = Arc::new(AtomicBool::new(false));
            let closing_started = Arc::new(AtomicBool::new(false));
            let allow_close = Arc::new(AtomicBool::new(false));

            #[cfg(target_os = "linux")]
            {
                use webkit2gtk::{
                    HardwareAccelerationPolicy, SettingsExt, WebContextExt,
                    WebProcessTerminationReason, WebViewExt,
                };

                let web_crash_count = Arc::new(AtomicU32::new(0));
                let log_for_wv = log_file.clone();
                let data_for_wv = data_dir.clone();
                let crashed_for_wv = web_process_crashed.clone();
                let crash_count_for_wv = web_crash_count;
                let closing_for_wv = closing_started.clone();
                let effective_mode = linux_graphics_for_setup.effective_mode;

                if let Err(err) = window.with_webview(move |platform_webview| {
                    let webview = platform_webview.inner();
                    if effective_mode == linux_runtime::GraphicsMode::Software {
                        if let Some(settings) = webview.settings() {
                            settings.set_hardware_acceleration_policy(
                                HardwareAccelerationPolicy::Never,
                            );
                        }
                    }
                    let sandbox_enabled = webview
                        .context()
                        .map(|ctx| ctx.is_sandbox_enabled())
                        .unwrap_or(false);
                    let hw_policy = webview
                        .settings()
                        .map(|s| format!("{:?}", s.hardware_acceleration_policy()))
                        .unwrap_or_else(|| "unknown".to_string());
                    append_scoped_log(
                        &log_for_wv,
                        "INFO",
                        "desktop.webkit.web",
                        &format!(
                            "WebKitWebView inicializada | sandbox_enabled={} | hw_accel_policy={} | gdk_display={}",
                            sandbox_enabled,
                            hw_policy,
                            linux_runtime::active_gdk_display_summary()
                        ),
                    );
                    if !sandbox_enabled {
                        append_scoped_log(
                            &log_for_wv,
                            "WARN",
                            "desktop.webkit.web",
                            "Sandbox do WebKitGTK está inativo nesta execução; verifique se há variável externa WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS",
                        );
                    }

                    let log_term = log_for_wv.clone();
                    let data_term = data_for_wv.clone();
                    let crashed_term = crashed_for_wv.clone();
                    let count_term = crash_count_for_wv.clone();
                    let closing_term = closing_for_wv.clone();
                    webview.connect_web_process_terminated(move |wv, reason| {
                        let reason_label = match reason {
                            WebProcessTerminationReason::Crashed => "CRASHED",
                            WebProcessTerminationReason::ExceededMemoryLimit => {
                                "EXCEEDED_MEMORY_LIMIT"
                            }
                            WebProcessTerminationReason::TerminatedByApi => "TERMINATED_BY_API",
                            _ => "UNKNOWN",
                        };
                        let (web_pids, gpu_pids, net_pids) =
                            linux_runtime::collect_webkit_child_pids(std::process::id());
                        let proc_mem = linux_runtime::format_process_tree_memory(
                            std::process::id(),
                            &web_pids,
                            &gpu_pids,
                        );
                        let attempt = count_term.fetch_add(1, Ordering::SeqCst) + 1;
                        let msg = format!(
                            "WebKitWebProcess encerrado inesperadamente (reason={}, attempt={}, web_pids={:?}, gpu_pids={:?}, net_pids={:?}, mem=[{}], gdk_display={}). Para fallback gráfico reversível sem desativar sandbox, tente --graphics-mode=shm, --graphics-mode=no-dmabuf ou --graphics-mode=xwayland.",
                            reason_label,
                            attempt,
                            web_pids,
                            gpu_pids,
                            net_pids,
                            proc_mem,
                            linux_runtime::active_gdk_display_summary()
                        );
                        log_scoped_error_in(Some(&data_term), "desktop.webkit.web", &msg);
                        if closing_term.load(Ordering::SeqCst) {
                            crashed_term.store(true, Ordering::SeqCst);
                            return;
                        }
                        if attempt <= 1
                            && !matches!(reason, WebProcessTerminationReason::TerminatedByApi)
                        {
                            append_scoped_log(
                                &log_term,
                                "WARN",
                                "desktop.webkit.web",
                                "Tentando recarga segura única após queda do WebKitWebProcess (backend Node e dados locais preservados)",
                            );
                            wv.reload();
                        } else {
                            crashed_term.store(true, Ordering::SeqCst);
                        }
                    });

                    let log_load = log_for_wv.clone();
                    webview.connect_load_failed(move |_wv, load_event, failing_uri, err| {
                        append_scoped_log(
                            &log_load,
                            "ERROR",
                            "desktop.webkit.web",
                            &format!(
                                "Falha de carregamento na WebView (event={:?}, uri={}, error={})",
                                load_event, failing_uri, err
                            ),
                        );
                        false
                    });
                }) {
                    append_scoped_log(
                        &log_file,
                        "WARN",
                        "desktop.webkit.web",
                        &format!("Não foi possível inspecionar WebKitWebView: {}", err),
                    );
                }
            }

            app.manage(instance_lock);
            app.manage(backend);

            let handle_for_close = app.handle().clone();
            let handle_for_destroy = app.handle().clone();
            let win_for_close = window.clone();
            let allow_close_for_event = allow_close.clone();
            let closing_started_for_event = closing_started.clone();
            let web_crashed_for_close = web_process_crashed.clone();
            let log_file_for_close = log_file.clone();
            let token_for_close = shutdown_token.clone();

            window.on_window_event(move |event| match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if allow_close_for_event.load(Ordering::SeqCst) {
                        return;
                    }
                    api.prevent_close();
                    if closing_started_for_event.swap(true, Ordering::SeqCst) {
                        return;
                    }
                    let handle_bg = handle_for_close.clone();
                    let win_bg = win_for_close.clone();
                    let allow_bg = allow_close_for_event.clone();
                    let web_crashed_bg = web_crashed_for_close.clone();
                    let log_file_bg = log_file_for_close.clone();
                    let token_bg = token_for_close.clone();
                    thread::spawn(move || {
                        coordinate_orderly_shutdown(
                            &handle_bg,
                            &win_bg,
                            &allow_bg,
                            &web_crashed_bg,
                            &log_file_bg,
                            port,
                            &token_bg,
                        );
                    });
                }
                WindowEvent::Destroyed => {
                    if let Some(state) = handle_for_destroy.try_state::<Backend>() {
                        state.stop();
                    }
                }
                _ => {}
            });

            // Watchdog thread: distinguishes unexpected Node backend crashes,
            // Linux WebKitGPUProcess restarts/exits, and handles SIGTERM/SIGINT cleanly.
            let handle_watch = app.handle().clone();
            #[cfg(target_os = "linux")]
            let win_watch = window.clone();
            let log_watch = log_file.clone();
            let data_watch = data_dir.clone();
            let runtime_log_watch = runtime_log.clone();
            let closing_watch = closing_started.clone();
            thread::spawn(move || {
                #[cfg(target_os = "linux")]
                let mut observed_gpu_pids: Vec<u32> = Vec::new();
                #[cfg(target_os = "linux")]
                let mut signal_handled_at: Option<Instant> = None;
                let mut ticks: u64 = 0;

                loop {
                    thread::sleep(Duration::from_millis(250));
                    ticks = ticks.wrapping_add(1);

                    let Some(backend_state) = handle_watch.try_state::<Backend>() else {
                        break;
                    };
                    if backend_state.is_shutting_down() {
                        break;
                    }

                    #[cfg(target_os = "linux")]
                    if SIGNAL_SHUTDOWN_REQUESTED.load(Ordering::SeqCst) {
                        if signal_handled_at.is_none() {
                            signal_handled_at = Some(Instant::now());
                            append_scoped_log(
                                &log_watch,
                                "INFO",
                                "desktop.rust",
                                "Sinal SIGTERM/SIGINT recebido; acionando encerramento ordenado com confirmação de persistência",
                            );
                            let _ = win_watch.close();
                        } else if let Some(started) = signal_handled_at {
                            if started.elapsed() >= Duration::from_secs(7) {
                                append_scoped_log(
                                    &log_watch,
                                    "WARN",
                                    "desktop.rust",
                                    "Timeout de sinal SIGTERM/SIGINT; encerrando backend Node diretamente",
                                );
                                backend_state.stop();
                                handle_watch.exit(0);
                                break;
                            }
                        }
                    }

                    // Check unexpected Node backend termination every ~1s
                    if ticks % 4 == 0 {
                        if let Ok(mut guard) = backend_state.child.lock() {
                            if let Some(child) = guard.as_mut() {
                                if let Ok(Some(status)) = child.try_wait() {
                                    let _ = guard.take();
                                    if !backend_state.is_shutting_down()
                                        && !closing_watch.load(Ordering::SeqCst)
                                    {
                                        let tail = read_log_tail(&runtime_log_watch, 12, 1536);
                                        let msg = format!(
                                            "Backend Node encerrou inesperadamente durante a sessão (pid={}, {}). Tail: {}",
                                            backend_state.pid,
                                            format_exit_status(status),
                                            if tail.is_empty() { "(vazio)" } else { &tail }
                                        );
                                        log_scoped_error_in(
                                            Some(&data_watch),
                                            "desktop.node",
                                            &msg,
                                        );
                                    }
                                    break;
                                }
                            } else {
                                break;
                            }
                        }
                    }

                    // Track WebKitWebProcess/WebKitGPUProcess lifecycle and memory on Linux every ~1.5s
                    #[cfg(target_os = "linux")]
                    if ticks % 6 == 0 && !closing_watch.load(Ordering::SeqCst) {
                        let (web_pids, gpu_pids, _net_pids) =
                            linux_runtime::collect_webkit_child_pids(std::process::id());
                        if gpu_pids != observed_gpu_pids {
                            let proc_mem = linux_runtime::format_process_tree_memory(
                                std::process::id(),
                                &web_pids,
                                &gpu_pids,
                            );
                            if observed_gpu_pids.is_empty() && !gpu_pids.is_empty() {
                                append_scoped_log(
                                    &log_watch,
                                    "INFO",
                                    "desktop.webkit.gpu",
                                    &format!("WebKitGPUProcess ativo (pids={:?}, {})", gpu_pids, proc_mem),
                                );
                            } else if !observed_gpu_pids.is_empty() {
                                log_scoped_error_in(
                                    Some(&data_watch),
                                    "desktop.webkit.gpu",
                                    &format!(
                                        "WebKitGPUProcess alterado/encerrado inesperadamente (antes={:?}, agora={:?}, {})",
                                        observed_gpu_pids, gpu_pids, proc_mem
                                    ),
                                );
                            }
                            observed_gpu_pids = gpu_pids;
                        }
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
    {
        Ok(app) => app,
        Err(err) => {
            let msg = format!("Falha ao inicializar CatHub Desktop: {}", err);
            log_error_in(Some(&data_dir), &msg);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_paths_ini_including_linux_graphics_options() {
        let ini = "
# comment
DATA_DIR=/tmp/cathub-data
LINUX_GRAPHICS_MODE=no-dmabuf
LINUX_RENDER_DEVICE=/dev/dri/renderD128
";
        let cfg = parse_paths_ini(ini);
        assert_eq!(cfg.data_dir, Some(PathBuf::from("/tmp/cathub-data")));
        assert_eq!(cfg.linux_graphics_mode.as_deref(), Some("no-dmabuf"));
        assert_eq!(
            cfg.linux_render_device.as_deref(),
            Some("/dev/dri/renderD128")
        );
    }

    #[test]
    fn parses_cli_flags_for_graphics_mode_and_diagnostics() {
        let opts = parse_cli_options([
            "--graphics-mode=shm",
            "--render-device",
            "/dev/dri/renderD128",
            "--diagnostics",
        ]);
        assert_eq!(opts.graphics_mode.as_deref(), Some("shm"));
        assert_eq!(opts.render_device.as_deref(), Some("/dev/dri/renderD128"));
        assert!(opts.print_diagnostics);
    }

    #[test]
    fn parses_shutdown_status_and_instance_meta() {
        let pending = parse_shutdown_status_json(
            r#"{"ok":true,"ack":null,"activeWrites":2,"vaultLocked":false}"#,
        )
        .unwrap();
        assert!(!pending.ack_received);
        assert_eq!(pending.active_writes, 2);

        let done = parse_shutdown_status_json(
            r#"{"ok":true,"ack":{"ok":true,"unsavedCount":0},"activeWrites":0,"vaultLocked":false}"#,
        )
        .unwrap();
        assert!(done.ack_received);
        assert!(done.ack_ok);
        assert_eq!(done.active_writes, 0);

        let meta = parse_instance_meta_json(r#"{"pid":4242,"port":43187,"origin":"http://127.0.0.1:43187"}"#);
        assert_eq!(meta.pid, Some(4242));
        assert_eq!(meta.port, Some(43187));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn graphics_mode_validation_rejects_invalid_render_device_and_unknown_mode() {
        assert_eq!(
            linux_runtime::GraphicsMode::parse("auto"),
            Some(linux_runtime::GraphicsMode::Auto)
        );
        assert_eq!(
            linux_runtime::GraphicsMode::parse("shm"),
            Some(linux_runtime::GraphicsMode::Shm)
        );
        assert_eq!(
            linux_runtime::GraphicsMode::parse("no-dmabuf"),
            Some(linux_runtime::GraphicsMode::NoDmabuf)
        );
        assert_eq!(
            linux_runtime::GraphicsMode::parse("xwayland"),
            Some(linux_runtime::GraphicsMode::XWayland)
        );
        assert_eq!(
            linux_runtime::GraphicsMode::parse("software"),
            Some(linux_runtime::GraphicsMode::Software)
        );
        assert_eq!(linux_runtime::GraphicsMode::parse("ozone-chromium"), None);
        assert!(linux_runtime::validate_render_device_path("/etc/passwd").is_err());
        assert!(!linux_runtime::x11_display_available(""));
    }
}
