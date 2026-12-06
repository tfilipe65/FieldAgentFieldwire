// The window shows the web app. In `tauri dev` that is the dev server (npm run dev, port 3350).
// Installed, it is the Next server bundled with the installer: this process starts it from the
// bundled Node on a free local port and points the window at it. All data (the embedded
// Postgres database, uploaded files and the session secret) lives in
// %LOCALAPPDATA%\net.algarvebuilders.siteagent.
use std::{
  fs,
  net::{SocketAddr, TcpListener, TcpStream},
  path::{Path, PathBuf},
  process::{Child, Command, Stdio},
  sync::Mutex,
  thread::sleep,
  time::{Duration, Instant},
};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

// The window title: the app and who it is from.
const APP_TITLE: &str = "SiteAgent - Algarve Builders";

/// Paints the title bar the same navy as the side menu (Windows 11; older Windows keeps its normal bar).
#[cfg(windows)]
fn colour_title_bar(window: &tauri::WebviewWindow) {
  use std::ffi::c_void;
  use windows::Win32::{
    Foundation::{COLORREF, HWND},
    Graphics::Dwm::{DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute},
  };
  let Ok(hwnd) = window.hwnd() else { return };
  let hwnd = HWND(hwnd.0);
  // COLORREF is 0x00BBGGRR: #14263a is the side menu, white for the buttons
  let navy = COLORREF(0x14 | (0x26 << 8) | (0x3a << 16));
  let white = COLORREF(0x00ff_ffff);
  let dark: u32 = 1;
  unsafe {
    let set = |attr, v: *const c_void, size: usize| {
      let _ = DwmSetWindowAttribute(hwnd, attr, v, size as u32);
    };
    set(DWMWA_USE_IMMERSIVE_DARK_MODE, &dark as *const u32 as *const c_void, std::mem::size_of::<u32>());
    set(DWMWA_CAPTION_COLOR, &navy as *const COLORREF as *const c_void, std::mem::size_of::<COLORREF>());
    set(DWMWA_BORDER_COLOR, &navy as *const COLORREF as *const c_void, std::mem::size_of::<COLORREF>());
    set(DWMWA_TEXT_COLOR, &white as *const COLORREF as *const c_void, std::mem::size_of::<COLORREF>());
  }
  // the small program icon at the left of the title bar is a plain square in the title bar's own colour, so it is invisible
  // (a transparent one is drawn black); the taskbar and the program file keep the real icon
  let plain: Vec<u8> = (0..16 * 16).flat_map(|_| [0x14u8, 0x26, 0x3a, 0xff]).collect();
  let _ = window.set_icon(tauri::image::Image::new_owned(plain, 16, 16));
  big_icon(hwnd);
}

/// The large icon (taskbar, Alt+Tab). Only the small one was ever set, so Windows showed its stock program icon there.
#[cfg(windows)]
fn big_icon(hwnd: windows::Win32::Foundation::HWND) {
  use windows::Win32::{
    Foundation::{LPARAM, WPARAM},
    Graphics::Gdi::{CreateBitmap, DeleteObject},
    UI::WindowsAndMessaging::{CreateIconIndirect, ICON_BIG, ICONINFO, SendMessageW, WM_SETICON},
  };
  let Ok(img) = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128@2x.png")) else { return };
  let (w, h) = (img.width() as i32, img.height() as i32);
  // RGBA -> the BGRA order Windows wants
  let bgra: Vec<u8> = img.rgba().chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
  unsafe {
    let colour = CreateBitmap(w, h, 1, 32, Some(bgra.as_ptr() as *const _));
    let mask = CreateBitmap(w, h, 1, 1, None);
    let info = ICONINFO { fIcon: true.into(), xHotspot: 0, yHotspot: 0, hbmMask: mask, hbmColor: colour };
    if let Ok(icon) = CreateIconIndirect(&info) {
      SendMessageW(hwnd, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(icon.0 as isize)));
    }
    let _ = DeleteObject(colour.into());
    let _ = DeleteObject(mask.into());
  }
}

struct Server(Mutex<Option<Child>>);

fn plain(p: PathBuf) -> PathBuf {
  // Windows can hand back \\?\C:\... paths; Node and Next are happier without the prefix.
  let s = p.to_string_lossy().to_string();
  PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s))
}

// The Offsider Estimator sends budgets to this port, so it is always tried first; another free one is used if something else has it.
const HOME_PORT: u16 = 47890;

fn free_port() -> u16 {
  if TcpListener::bind(("127.0.0.1", HOME_PORT)).is_ok() {
    return HOME_PORT;
  }
  TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).expect("no free local port")
}

// Signs the login session. Made once per PC and kept next to the database.
fn auth_secret(data_dir: &Path) -> String {
  let file = data_dir.join("auth-secret");
  if let Ok(s) = fs::read_to_string(&file) {
    let s = s.trim().to_string();
    if s.len() >= 32 {
      return s;
    }
  }
  let mut bytes = [0u8; 32];
  getrandom::fill(&mut bytes).expect("random bytes");
  let secret: String = bytes.iter().map(|b| format!("{:02x}", b)).collect();
  let _ = fs::create_dir_all(data_dir);
  let _ = fs::write(&file, &secret);
  secret
}

fn start_server(app: &tauri::AppHandle) -> Result<(Child, u16), String> {
  let resources = plain(app.path().resource_dir().map_err(|e| e.to_string())?.join("app"));
  let data_dir = plain(app.path().app_local_data_dir().map_err(|e| e.to_string())?);
  fs::create_dir_all(&data_dir).map_err(|e| format!("Cannot create {}: {e}", data_dir.display()))?;

  let node = resources.join(if cfg!(windows) { "node.exe" } else { "node" });
  let server_dir = resources.join("server");
  if !node.exists() || !server_dir.join("server.js").exists() {
    return Err(format!("The app files are missing from {}", resources.display()));
  }

  // A GUI app has no console, so Node would inherit invalid output handles: give it a log file instead.
  let log = fs::File::create(data_dir.join("server.log")).map_err(|e| format!("Cannot create the log file: {e}"))?;
  let log_err = log.try_clone().map_err(|e| e.to_string())?;

  let port = free_port();
  let mut cmd = Command::new(&node);
  cmd
    .arg("server.js")
    .current_dir(&server_dir)
    // A pipe the app keeps open to the server. Quitting closes it, which the server takes as "shut down properly now"
    // (it closes the database before exiting). Killing the server instead can leave a database damaged.
    .stdin(Stdio::piped())
    .stdout(Stdio::from(log))
    .stderr(Stdio::from(log_err))
    .env("PORT", port.to_string())
    .env("HOSTNAME", "127.0.0.1")
    .env("NODE_ENV", "production")
    .env("SITEAGENT_SHUTDOWN_ON_STDIN_CLOSE", "1")
    .env("SITEAGENT_DATA_DIR", &data_dir)
    .env("SITEAGENT_RESOURCES_DIR", &resources)
    .env("AUTH_SECRET", auth_secret(&data_dir));
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
  }
  let mut child = cmd.spawn().map_err(|e| format!("Cannot start the app server: {e}"))?;

  let addr: SocketAddr = ([127, 0, 0, 1], port).into();
  let deadline = Instant::now() + Duration::from_secs(60);
  while Instant::now() < deadline {
    if TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok() {
      return Ok((child, port));
    }
    if let Ok(Some(status)) = child.try_wait() {
      return Err(format!("The app server stopped while starting ({status})."));
    }
    sleep(Duration::from_millis(250));
  }
  let _ = child.kill();
  Err("The app server did not start in time.".to_string())
}

/// This app used to be called FieldAgentFieldwire. If an old data folder is still there and the new one is not, move it over, so nothing is lost.
fn move_old_data_folder() {
  let Some(base) = std::env::var_os("LOCALAPPDATA") else { return };
  let base = PathBuf::from(base);
  let (old, new) = (base.join("net.algarvebuilders.fieldagent-fieldwire"), base.join("net.algarvebuilders.siteagent"));
  if old.exists() && !new.exists() {
    let _ = fs::rename(&old, &new);
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  move_old_data_folder();
  let app = tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
      }
    }))
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_window_state::Builder::default().build())
    .setup(|app| {
      app.manage(Server(Mutex::new(None)));
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }

      // Debug: straight to the dev server. Release: the splash page first, then the bundled server.
      let first = if cfg!(debug_assertions) {
        WebviewUrl::External("http://localhost:3350".parse().unwrap())
      } else {
        WebviewUrl::App("index.html".into())
      };
      let window = WebviewWindowBuilder::new(app, "main", first)
        .title(APP_TITLE)
        .inner_size(1440.0, 900.0)
        .min_inner_size(1024.0, 640.0)
        .center()
        .maximized(true)
        .build()?;
      #[cfg(windows)]
      colour_title_bar(&window);

      if !cfg!(debug_assertions) {
        let handle = app.handle().clone();
        std::thread::spawn(move || match start_server(&handle) {
          Ok((child, port)) => {
            *handle.state::<Server>().0.lock().unwrap() = Some(child);
            let _ = window.navigate(format!("http://127.0.0.1:{port}/").parse().unwrap());
          }
          Err(msg) => {
            let text = msg.replace('\\', "\\\\").replace('\'', "\\'");
            let _ = window.eval(format!("document.querySelector('p').textContent = '{text}'"));
          }
        });
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application");

  app.run(|handle, event| {
    if let RunEvent::Exit = event {
      if let Some(server) = handle.try_state::<Server>() {
        if let Some(mut child) = server.0.lock().unwrap().take() {
          // Close the pipe to the server's input: it closes the database properly and exits by itself.
          drop(child.stdin.take());
          let deadline = Instant::now() + Duration::from_secs(25);
          loop {
            match child.try_wait() {
              Ok(Some(_)) => break,
              Ok(None) if Instant::now() < deadline => sleep(Duration::from_millis(100)),
              // still running after 25 seconds (or the check failed): only now is it stopped by force
              _ => {
                let _ = child.kill();
                break;
              }
            }
          }
        }
      }
    }
  });
}
