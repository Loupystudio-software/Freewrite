// Embeds the NSIS installer that electron-builder made (FREEWRITE_PAYLOAD) and
// its unpacked size (FREEWRITE_PAYLOAD_SIZE, bytes) for the progress bar.
// Without FREEWRITE_PAYLOAD the installer builds in demo mode: it shows the
// whole flow and simulates the install, which is handy while working on the UI.
use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=FREEWRITE_PAYLOAD");
    println!("cargo:rerun-if-env-changed=FREEWRITE_PAYLOAD_SIZE");
    println!("cargo:rerun-if-env-changed=FREEWRITE_VERSION");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("payload.bin");
    match env::var("FREEWRITE_PAYLOAD") {
        Ok(path) if !path.is_empty() => {
            println!("cargo:rerun-if-changed={path}");
            fs::copy(&path, &out).expect("FREEWRITE_PAYLOAD: cannot read the NSIS installer");
        }
        _ => fs::write(&out, b"").unwrap(),
    }
    let size = env::var("FREEWRITE_PAYLOAD_SIZE").unwrap_or_else(|_| "320000000".into());
    println!("cargo:rustc-env=FW_PAYLOAD_SIZE={size}");
    let version = env::var("FREEWRITE_VERSION").unwrap_or_else(|_| "dev".into());
    println!("cargo:rustc-env=FW_VERSION={version}");
    tauri_build::build()
}
