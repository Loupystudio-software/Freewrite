// Freewrite Setup: the skinned installer (issue #156).
//
// The page in ../ui draws the splash, the intro and the skin. This side only
// does what a page can't: capture the desktop for the intro blur, run the
// embedded NSIS installer silently and report its progress, tidy shortcuts,
// register file types, remember the user's choices and start Freewrite.
//
// `freewrite.setup.exe /S` (or --silent) skips every window and just runs the
// payload silently. When WebView2 is missing, the plain NSIS wizard runs
// instead, so the installer always works.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

static PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.bin"));
const PAYLOAD_SIZE: &str = env!("FW_PAYLOAD_SIZE");
const VERSION: &str = env!("FW_VERSION");

fn demo() -> bool {
    PAYLOAD.is_empty()
}

fn expected_bytes() -> u64 {
    PAYLOAD_SIZE.parse().unwrap_or(320_000_000)
}

// --- Settings remembered between runs (and for updates) ------------------------

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    skip_intro: bool,
    muted: bool,
}

fn config_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from))
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(std::env::temp_dir);
    base.join("Freewrite Setup")
}

#[tauri::command]
fn load_settings() -> Settings {
    fs::read(config_dir().join("settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

#[tauri::command]
fn save_settings(settings: Settings) {
    let dir = config_dir();
    let _ = fs::create_dir_all(&dir);
    if let Ok(json) = serde_json::to_vec_pretty(&settings) {
        let _ = fs::write(dir.join("settings.json"), json);
    }
}

// --- Info for the page ------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    version: String,
    demo: bool,
    default_dir: String,
    required_bytes: u64,
}

fn default_dir() -> PathBuf {
    // electron-builder's per-user location.
    std::env::var_os("LOCALAPPDATA")
        .map(|p| PathBuf::from(p).join("Programs").join("Freewrite"))
        .unwrap_or_else(|| std::env::temp_dir().join("Freewrite"))
}

#[tauri::command]
fn info() -> Info {
    Info {
        version: VERSION.into(),
        demo: demo(),
        default_dir: default_dir().to_string_lossy().into(),
        required_bytes: expected_bytes(),
    }
}

// --- Desktop capture for the intro ---------------------------------------------------

/// A small JPEG of the screen under (x, y), as a data URL. The page blurs it, so
/// a quarter of the size is plenty and keeps it fast. None when capture fails.
#[tauri::command]
fn capture_desktop(x: i32, y: i32) -> Option<String> {
    use base64::Engine;
    let monitor = xcap::Monitor::from_point(x, y).ok()?;
    let shot = monitor.capture_image().ok()?;
    let (w, h) = (shot.width() / 4, shot.height() / 4);
    let small = image::imageops::thumbnail(&shot, w.max(1), h.max(1));
    let rgb = image::DynamicImage::ImageRgba8(small).to_rgb8();
    let mut jpeg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 70)
        .encode_image(&rgb)
        .ok()?;
    Some(format!(
        "data:image/jpeg;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(jpeg)
    ))
}

// --- Install --------------------------------------------------------------------------

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct InstallOptions {
    dir: String,
    desktop_shortcut: bool,
    start_menu: bool,
    file_types: bool,
}

#[derive(Serialize, Clone)]
struct Progress {
    percent: f64,
    file: String,
}

#[derive(Serialize, Clone)]
struct Done {
    ok: bool,
    message: String,
}

fn write_payload() -> std::io::Result<PathBuf> {
    let dir = std::env::temp_dir().join(format!("freewrite-setup-{}", std::process::id()));
    fs::create_dir_all(&dir)?;
    let path = dir.join("freewrite.update.exe");
    fs::write(&path, PAYLOAD)?;
    Ok(path)
}

/// Bytes under `dir` and the newest file name, for the progress bar and log.
fn scan(dir: &Path) -> (u64, String) {
    fn walk(p: &Path, total: &mut u64, newest: &mut (std::time::SystemTime, String), root: &Path) {
        let Ok(entries) = fs::read_dir(p) else { return };
        for e in entries.flatten() {
            let Ok(meta) = e.metadata() else { continue };
            if meta.is_dir() {
                walk(&e.path(), total, newest, root);
            } else {
                *total += meta.len();
                if let Ok(m) = meta.modified() {
                    if m > newest.0 {
                        let rel = e.path().strip_prefix(root).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_default();
                        *newest = (m, rel);
                    }
                }
            }
        }
    }
    let mut total = 0;
    let mut newest = (std::time::UNIX_EPOCH, String::new());
    walk(dir, &mut total, &mut newest, dir);
    (total, newest.1)
}

fn run_install(app: &AppHandle, opts: &InstallOptions) -> Result<(), String> {
    let dir = PathBuf::from(&opts.dir);
    if demo() {
        let files = ["resources/app.asar", "Freewrite.exe", "locales/en-US.pak", "resources/LICENSE.txt", "Uninstall Freewrite.exe"];
        for i in 0..=100 {
            let _ = app.emit("install-progress", Progress { percent: i as f64, file: files[i % files.len()].into() });
            thread::sleep(Duration::from_millis(60));
        }
        return Ok(());
    }
    let payload = write_payload().map_err(|e| format!("Could not unpack the installer: {e}"))?;
    let mut child = Command::new(&payload)
        .arg("/S")
        .arg("/currentuser")
        .arg(format!("/D={}", dir.display())) // must stay the last argument
        .spawn()
        .map_err(|e| format!("Could not start the installer: {e}"))?;
    let expected = expected_bytes().max(1) as f64;
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        let (bytes, file) = scan(&dir);
        // Size-based, capped below 100 until NSIS really exits.
        let pct = (bytes as f64 / expected * 100.0).min(97.0);
        let _ = app.emit("install-progress", Progress { percent: pct, file });
        if started.elapsed() > Duration::from_secs(900) {
            let _ = child.kill();
            return Err("The installer took too long and was stopped.".into());
        }
        thread::sleep(Duration::from_millis(150));
    };
    let _ = fs::remove_dir_all(payload.parent().unwrap());
    if !status.success() {
        return Err(format!("The installer stopped with code {}.", status.code().unwrap_or(-1)));
    }
    tidy_shortcuts(opts);
    if opts.file_types {
        register_file_types(&dir);
    }
    let _ = app.emit("install-progress", Progress { percent: 100.0, file: "Done".into() });
    Ok(())
}

/// NSIS always makes both shortcuts; remove the ones the user unticked.
fn tidy_shortcuts(opts: &InstallOptions) {
    let mut remove = Vec::new();
    if !opts.desktop_shortcut {
        for var in ["USERPROFILE", "OneDrive"] {
            if let Some(base) = std::env::var_os(var) {
                remove.push(PathBuf::from(base).join("Desktop").join("Freewrite.lnk"));
            }
        }
    }
    if !opts.start_menu {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            remove.push(PathBuf::from(appdata).join(r"Microsoft\Windows\Start Menu\Programs\Freewrite.lnk"));
        }
    }
    for p in remove {
        let _ = fs::remove_file(p);
    }
}

/// .fwdb, .fwdd and .fwtt open with Freewrite; .json and .asset only get
/// Freewrite in their "Open with" list, so other editors keep them.
/// The NSIS uninstaller removes these keys (apps/desktop/build/installer.nsh).
#[cfg(windows)]
fn register_file_types(dir: &Path) {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let exe = dir.join("Freewrite.exe");
    let classes = match RegKey::predef(HKEY_CURRENT_USER).create_subkey(r"Software\Classes") {
        Ok((k, _)) => k,
        Err(_) => return,
    };
    let own = ["fwdb", "fwdd", "fwtt"];
    for ext in own.iter().chain(["json", "asset"].iter()) {
        let prog = format!("Freewrite.{ext}");
        if let Ok((k, _)) = classes.create_subkey(&prog) {
            let _ = k.set_value("", &format!("Freewrite {} file", ext.to_uppercase()));
            if let Ok((icon, _)) = k.create_subkey("DefaultIcon") {
                let _ = icon.set_value("", &format!("\"{}\",0", exe.display()));
            }
            if let Ok((cmd, _)) = k.create_subkey(r"shell\open\command") {
                let _ = cmd.set_value("", &format!("\"{}\" \"%1\"", exe.display()));
            }
        }
        if let Ok((k, _)) = classes.create_subkey(format!(".{ext}")) {
            if own.contains(ext) {
                let _ = k.set_value("", &prog);
            }
            if let Ok((with, _)) = k.create_subkey("OpenWithProgids") {
                let _ = with.set_value(&prog, &"");
            }
        }
    }
}

#[cfg(not(windows))]
fn register_file_types(_dir: &Path) {}

#[tauri::command]
fn install(app: AppHandle, options: InstallOptions) {
    thread::spawn(move || {
        let done = match run_install(&app, &options) {
            Ok(()) => Done { ok: true, message: String::new() },
            Err(message) => Done { ok: false, message },
        };
        let _ = app.emit("install-done", done);
    });
}

#[tauri::command]
fn launch_app(dir: String) {
    if demo() {
        return;
    }
    let _ = Command::new(PathBuf::from(dir).join("Freewrite.exe")).spawn();
}

#[tauri::command]
fn open_url(url: String) {
    if !(url.starts_with("https://")) {
        return;
    }
    #[cfg(windows)]
    let _ = Command::new("explorer").arg(&url).spawn();
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(&url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = Command::new("xdg-open").arg(&url).spawn();
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

// --- Entry -------------------------------------------------------------------------

/// No UI: run the payload with the given NSIS arguments and wait for it.
fn run_plain(args: &[&str]) -> i32 {
    if demo() {
        return 0;
    }
    let Ok(payload) = write_payload() else { return 1 };
    let code = Command::new(&payload).args(args).status().ok().and_then(|s| s.code()).unwrap_or(1);
    let _ = fs::remove_dir_all(payload.parent().unwrap());
    code
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let silent = args.iter().any(|a| a.eq_ignore_ascii_case("/S") || a == "--silent");
    if silent {
        // Pass the caller's NSIS arguments through (e.g. /S /D=path).
        let pass: Vec<&str> = args.iter().map(String::as_str).filter(|a| *a != "--silent").collect();
        let pass = if pass.is_empty() { vec!["/S"] } else { pass };
        std::process::exit(run_plain(&pass));
    }
    if tauri::webview_version().is_err() {
        // No WebView2: fall back to the standard wizard.
        std::process::exit(run_plain(&[]));
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            info,
            load_settings,
            save_settings,
            capture_desktop,
            install,
            launch_app,
            open_url,
            quit
        ])
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_title("Freewrite Setup");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Freewrite Setup could not start");
}
