//! Custom verified updater replacing `tauri-plugin-updater`.
//! Downloads `Nodera-<ver>-setup.exe` to %TEMP%, verifies Ed25519 minisign signature AND SHA-256,
//! then launches it with `--update` and exits the running app.

use nodera_installer_core::compare_semver;
use nodera_installer_core::crypto::verify_downloaded_artifact;
use serde::Deserialize;
use std::cmp::Ordering;
use std::io::{Read, Write};
use std::process::Command;
use tauri::Emitter;

pub const NODERA_FEED_URL: &str =
    "https://github.com/thaarfknight-star/nodera/releases/download/update-feed/latest.json";

pub const NODERA_UPDATER_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDZCMUMyQTUxMDdDMjgwQTQKUldTa2dNSUhVU29jYTV1czZuWjNLakJmbnBtc2F2QjBHRlJyZUlsS0ErM2FnSEdZajNUVWlHVmgK";

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateFeed {
    pub version: String,
    pub notes: Option<String>,
    pub platforms: std::collections::HashMap<String, PlatformAsset>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PlatformAsset {
    pub url: String,
    pub signature: String,
    #[serde(default)]
    pub sha256: String,
}

pub fn fetch_feed() -> Result<UpdateFeed, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent("Nodera-Updater/1.6")
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("http client error: {e}"))?;

    client
        .get(NODERA_FEED_URL)
        .send()
        .map_err(|e| format!("Failed to reach update feed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Update feed HTTP error: {e}"))?
        .json::<UpdateFeed>()
        .map_err(|e| format!("Invalid update feed JSON: {e}"))
}

pub fn check_latest_update(
    current_version: &str,
) -> Result<Option<(String, Option<String>)>, String> {
    let feed = fetch_feed()?;
    if compare_semver(current_version, &feed.version) == Ordering::Less {
        Ok(Some((feed.version, feed.notes)))
    } else {
        Ok(None)
    }
}

pub fn download_verify_and_launch_setup(
    app: &tauri::AppHandle,
    current_version: &str,
) -> Result<bool, String> {
    let feed = fetch_feed()?;
    if compare_semver(current_version, &feed.version) != Ordering::Less {
        return Ok(false);
    }

    let asset = feed
        .platforms
        .get("windows-x86_64")
        .ok_or_else(|| "No windows-x86_64 installer found in update feed.".to_string())?;

    let client = reqwest::blocking::Client::builder()
        .user_agent("Nodera-Updater/1.6")
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| format!("http client error: {e}"))?;

    let mut resp = client
        .get(&asset.url)
        .send()
        .map_err(|e| format!("Download failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Download HTTP error: {e}"))?;

    let total = resp.content_length();
    let dest = std::env::temp_dir().join(format!("Nodera-{}-setup.exe", feed.version));
    let mut file =
        std::fs::File::create(&dest).map_err(|e| format!("create temp setup failed: {e}"))?;
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded = 0u64;

    loop {
        let n = resp
            .read(&mut buf)
            .map_err(|e| format!("stream read failed: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])
            .map_err(|e| format!("write failed: {e}"))?;
        downloaded = downloaded.saturating_add(n as u64);
        let _ = app.emit(
            "updater-progress",
            serde_json::json!({
                "downloaded": downloaded,
                "total": total,
            }),
        );
    }
    file.flush().map_err(|e| format!("flush failed: {e}"))?;
    drop(file);

    // Strictly verify BOTH Ed25519 minisign signature AND SHA-256 before executing!
    if let Err(err) = verify_downloaded_artifact(
        &dest,
        &asset.sha256,
        &asset.signature,
        NODERA_UPDATER_PUBKEY,
    ) {
        let _ = std::fs::remove_file(&dest);
        return Err(format!("Update verification failed: {err}"));
    }

    Command::new(&dest)
        .arg("--update")
        .spawn()
        .map_err(|e| format!("Failed to launch setup updater: {e}"))?;

    app.exit(0);
    Ok(true)
}
