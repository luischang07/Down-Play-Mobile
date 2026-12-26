use serde::Serialize;
use serde_json::Value;
use std::io::Write;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const RELEASES_API: &str = "https://api.github.com/repos/luischang07/Down-Play-Mobile/releases/latest";
const RELEASE_URL_PREFIX: &str = "https://github.com/luischang07/Down-Play-Mobile/releases/download/";
const MAX_APK_BYTES: u64 = 500 * 1024 * 1024;
pub const PROGRESS_EVENT: &str = "app-update-progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub version: String,
    pub url: String,
    pub size: u64,
    pub notes: String,
}

fn parse_version(v: &str) -> Vec<u64> {
    v.trim()
        .trim_start_matches(['v', 'V'])
        .split('-')
        .next()
        .unwrap_or("")
        .split('.')
        .map(|n| n.parse::<u64>().unwrap_or(0))
        .collect()
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    let a = parse_version(latest);
    let b = parse_version(current);
    let len = a.len().max(b.len()).max(3);
    for i in 0..len {
        let va = a.get(i).copied().unwrap_or(0);
        let vb = b.get(i).copied().unwrap_or(0);
        if va != vb {
            return va > vb;
        }
    }
    false
}

fn pick_apk_asset(release: &Value) -> Option<(String, u64)> {
    let assets = release.get("assets")?.as_array()?;
    let mut fallback: Option<(String, u64)> = None;
    for asset in assets {
        let name = asset.get("name").and_then(Value::as_str).unwrap_or("");
        if !name.to_ascii_lowercase().ends_with(".apk") {
            continue;
        }
        let url = asset
            .get("browser_download_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if !url.starts_with(RELEASE_URL_PREFIX) {
            continue;
        }
        let size = asset.get("size").and_then(Value::as_u64).unwrap_or(0);
        if name.to_ascii_lowercase().contains("universal") {
            return Some((url, size));
        }
        if fallback.is_none() {
            fallback = Some((url, size));
        }
    }
    fallback
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Down-Play-Mobile-Updater")
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

pub async fn check(current: &str) -> Result<Option<AppUpdateInfo>, String> {
    let resp = client()?
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("Update check failed (HTTP {})", resp.status().as_u16()));
    }
    let release: Value = resp.json().await.map_err(|e| e.to_string())?;
    if release.get("draft").and_then(Value::as_bool).unwrap_or(false)
        || release.get("prerelease").and_then(Value::as_bool).unwrap_or(false)
    {
        return Ok(None);
    }
    let tag = release.get("tag_name").and_then(Value::as_str).unwrap_or("");
    if tag.is_empty() || !is_newer(tag, current) {
        return Ok(None);
    }
    let Some((url, size)) = pick_apk_asset(&release) else {
        return Ok(None);
    };
    let notes = release
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("")
        .chars()
        .take(2000)
        .collect();
    Ok(Some(AppUpdateInfo {
        version: tag.trim_start_matches(['v', 'V']).to_string(),
        url,
        size,
        notes,
    }))
}

pub async fn download(app: &AppHandle, url: &str, version: &str) -> Result<PathBuf, String> {
    if !url.starts_with(RELEASE_URL_PREFIX) || !url.to_ascii_lowercase().ends_with(".apk") {
        return Err("Invalid update URL".into());
    }
    let safe_version: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .collect();
    if safe_version.is_empty() {
        return Err("Invalid update version".into());
    }
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("updates");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let final_name = format!("DownPlay-{safe_version}.apk");
    let final_path = dir.join(&final_name);
    let part_path = dir.join(format!("DownPlay-{safe_version}.apk.part"));
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.file_name().and_then(|n| n.to_str()) != Some(final_name.as_str()) {
                let _ = std::fs::remove_file(p);
            }
        }
    }

    let mut resp = client()?
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("Update download failed (HTTP {})", resp.status().as_u16()));
    }
    let total = resp.content_length().unwrap_or(0);
    if total > MAX_APK_BYTES {
        return Err("Update file is too large".into());
    }
    if final_path.is_file() {
        let existing_len = std::fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
        if (total > 0 && existing_len == total) || (total == 0 && existing_len > 1_000_000) {
            let _ = app.emit(PROGRESS_EVENT, 100i64);
            return Ok(final_path);
        }
        let _ = std::fs::remove_file(&final_path);
    }
    let mut file = std::fs::File::create(&part_path).map_err(|e| e.to_string())?;
    let mut received: u64 = 0;
    let mut last_pct: i64 = -1;
    let result: Result<(), String> = async {
        while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
            received += chunk.len() as u64;
            if received > MAX_APK_BYTES {
                return Err("Update file is too large".to_string());
            }
            file.write_all(&chunk).map_err(|e| e.to_string())?;
            if total > 0 {
                let pct = (received * 100 / total) as i64;
                if pct != last_pct {
                    last_pct = pct;
                    let _ = app.emit(PROGRESS_EVENT, pct);
                }
            }
        }
        file.flush().map_err(|e| e.to_string())?;
        Ok(())
    }
    .await;
    drop(file);
    if let Err(e) = result {
        let _ = std::fs::remove_file(&part_path);
        return Err(e);
    }
    if total > 0 && received != total {
        let _ = std::fs::remove_file(&part_path);
        return Err("Update download was incomplete".into());
    }
    std::fs::rename(&part_path, &final_path).map_err(|e| e.to_string())?;
    Ok(final_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(is_newer("v1.0.14", "1.0.13"));
        assert!(is_newer("1.1.0", "1.0.99"));
        assert!(!is_newer("1.0.13", "1.0.13"));
        assert!(!is_newer("v1.0.12", "1.0.13"));
    }

    #[test]
    fn picks_universal_apk_from_release_assets() {
        let release = serde_json::json!({"assets": [
            {"name": "a-arm64.apk", "size": 1, "browser_download_url": format!("{RELEASE_URL_PREFIX}v1/a-arm64.apk")},
            {"name": "a-universal.apk", "size": 2, "browser_download_url": format!("{RELEASE_URL_PREFIX}v1/a-universal.apk")},
            {"name": "evil.apk", "size": 3, "browser_download_url": "https://evil.example/evil.apk"}
        ]});
        let (url, size) = pick_apk_asset(&release).unwrap();
        assert!(url.ends_with("a-universal.apk"));
        assert_eq!(size, 2);
    }
}
