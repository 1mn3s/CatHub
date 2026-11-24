use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

struct Backend(Mutex<Child>);
impl Drop for Backend {
    fn drop(&mut self) {
        if let Ok(child) = self.0.get_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn healthy(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(200)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(300)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(300)));
    if write!(stream, "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", port).is_err() {
        return false;
    }
    let mut response = String::new();
    if stream.take(8192).read_to_string(&mut response).is_err() {
        return false;
    }
    response.starts_with("HTTP/1.1 200 ") && response.contains("LM Study Hub")
}

fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            // Development-only checkout. Packaging a relocatable backend is a later step.
            let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .parent().ok_or("Missing project root")?.to_path_buf();
            if !root.join("server/dist/index.js").is_file() || !root.join("web/dist/index.html").is_file() {
                return Err("Run npm ci and npm run build from the project root first".into());
            }
            // A separate loopback origin avoids accidentally connecting to an existing server.
            let listener = TcpListener::bind(("127.0.0.1", 0))?;
            let port = listener.local_addr()?.port();
            drop(listener);
            let origin = format!("http://127.0.0.1:{}", port);
            let child = Command::new("node")
                .arg(root.join("server/dist/index.js"))
                .current_dir(&root)
                .env("CATSTUDY_MODE", "PERSONAL_LOCAL")
                .env("HOST", "127.0.0.1")
                .env("PORT", port.to_string())
                .env("PUBLIC_ORIGIN", &origin)
                .stdin(Stdio::null())
                .spawn()?;
            let backend = Backend(Mutex::new(child));
            let deadline = Instant::now() + Duration::from_secs(20);
            loop {
                if backend.0.lock().unwrap().try_wait()?.is_some() {
                    return Err("CatStudy backend exited during startup".into());
                }
                if healthy(port) {
                    break;
                }
                if Instant::now() >= deadline {
                    return Err("CatStudy backend did not become ready".into());
                }
                thread::sleep(Duration::from_millis(150));
            }
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(origin.parse()?))
                .title("CatStudy Hub")
                .inner_size(1280.0, 850.0)
                .min_inner_size(390.0, 500.0)
                .build()?;
            app.manage(backend);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Unable to start CatStudy Desktop");
    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(backend) = handle.try_state::<Backend>() {
                if let Ok(mut child) = backend.0.lock() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    });
}
