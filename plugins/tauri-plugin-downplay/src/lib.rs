use std::net::IpAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::{OnceLock, RwLock};
use tauri::{
    AppHandle, Manager, Runtime, Url,
    plugin::{Builder, TauriPlugin},
};

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

pub mod error;
pub mod models;

pub use error::{Error, Result};
pub use models::*;

#[cfg(desktop)]
use desktop::DownPlay;
#[cfg(mobile)]
use mobile::DownPlay;

/// Extensions to [`tauri::AppHandle`] / [`tauri::Manager`] to access the Down-Play Android bridge.
pub trait DownPlayExt<R: Runtime> {
    fn downplay(&self) -> &DownPlay<R>;
}

impl<R: Runtime, T: Manager<R>> DownPlayExt<R> for T {
    fn downplay(&self) -> &DownPlay<R> {
        self.state::<DownPlay<R>>().inner()
    }
}

async fn run_blocking<T, F>(f: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::Message(format!("Blocking task failed: {e}")))?
}

#[tauri::command]
async fn get_public_dirs<R: Runtime>(app: AppHandle<R>) -> Result<PublicDirsResult> {
    run_blocking(move || app.downplay().get_public_dirs()).await
}

#[tauri::command]
async fn check_storage_permission<R: Runtime>(app: AppHandle<R>) -> Result<StoragePermissionStatus> {
    run_blocking(move || app.downplay().check_storage_permission()).await
}

#[tauri::command]
async fn request_storage_permission<R: Runtime>(app: AppHandle<R>) -> Result<StoragePermissionStatus> {
    run_blocking(move || app.downplay().request_storage_permission()).await
}

const ALLOWED_SHARE_MEDIA_EXTS: &[&str] = &[
    "mp4", "m4v", "webm", "mkv", "mov", "avi",
    "mp3", "m4a", "aac", "wav", "flac", "ogg", "opus",
];

const AMAZON_LOGIN_HOSTS: &[&str] = &[
    "music.amazon.com",
    "music.amazon.es",
    "music.amazon.com.mx",
    "music.amazon.co.uk",
    "music.amazon.de",
    "music.amazon.fr",
    "music.amazon.it",
    "music.amazon.co.jp",
    "music.amazon.ca",
    "music.amazon.com.br",
    "music.amazon.in",
    "music.amazon.com.au",
];

static PICKED_FOLDERS: OnceLock<RwLock<Vec<PathBuf>>> = OnceLock::new();

fn picked_folders() -> &'static RwLock<Vec<PathBuf>> {
    PICKED_FOLDERS.get_or_init(|| RwLock::new(Vec::new()))
}

pub fn is_picked_folder(path: &Path) -> bool {
    let Ok(list) = picked_folders().read() else {
        return false;
    };
    list.iter().any(|root| path.starts_with(root))
}

pub fn validate_login_browser_request(provider: &str, raw_url: &str) -> Result<(String, String)> {
    let provider_norm = provider.trim().to_ascii_lowercase();
    let trimmed_url = raw_url.trim();
    if trimmed_url.is_empty() || trimmed_url.chars().any(|c| c.is_control()) {
        return Err(Error::Message("Invalid login URL.".to_string()));
    }
    let parsed = Url::parse(trimmed_url)
        .map_err(|_| Error::Message("Invalid login URL.".to_string()))?;
    if parsed.scheme() != "https" {
        return Err(Error::Message("Login URL must use HTTPS.".to_string()));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(Error::Message("Login URL must not contain credentials.".to_string()));
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| Error::Message("Login URL missing host.".to_string()))?
        .to_ascii_lowercase();
    if host.parse::<IpAddr>().is_ok() || host == "localhost" {
        return Err(Error::Message("Local or IP hosts are not allowed.".to_string()));
    }

    let allowed = match provider_norm.as_str() {
        "youtube" => matches!(
            host.as_str(),
            "accounts.google.com"
                | "youtube.com"
                | "www.youtube.com"
                | "m.youtube.com"
                | "music.youtube.com"
        ),
        "spotify" => matches!(
            host.as_str(),
            "open.spotify.com" | "accounts.spotify.com" | "www.spotify.com" | "spotify.com"
        ),
        "amazon" => AMAZON_LOGIN_HOSTS.contains(&host.as_str()),
        "apple" => host == "music.apple.com",
        "site" => !host.ends_with(".localhost") && !host.ends_with(".local"),
        _ => return Err(Error::Message("Unsupported login provider.".to_string())),
    };

    if !allowed {
        return Err(Error::Message("URL host is not allowed for this provider.".to_string()));
    }

    Ok((provider_norm, trimmed_url.to_string()))
}

pub fn validate_share_file_path(raw_path: &str) -> Result<String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err(Error::Message("Invalid file path.".to_string()));
    }
    let p = Path::new(trimmed);
    for comp in p.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(Error::Message("Path traversal is not allowed.".to_string()));
        }
    }
    if let Ok(meta) = std::fs::symlink_metadata(p) {
        if meta.file_type().is_symlink() {
            return Err(Error::Message("Symlinks are not allowed.".to_string()));
        }
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !ALLOWED_SHARE_MEDIA_EXTS.contains(&ext.as_str()) {
        return Err(Error::Message("Unsupported file type for sharing.".to_string()));
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
async fn open_login_browser<R: Runtime>(
    app: AppHandle<R>,
    provider: String,
    url: String,
    site_domain: Option<String>,
) -> Result<LoginBrowserResult> {
    let (valid_provider, valid_url) = validate_login_browser_request(&provider, &url)?;
    let domain = site_domain.unwrap_or_default();
    run_blocking(move || {
        app.downplay().open_login_browser(LoginBrowserArgs {
            provider: valid_provider,
            url: valid_url,
            site_domain: domain,
        })
    })
    .await
}

#[tauri::command]
async fn clear_login_browser_data<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    run_blocking(move || app.downplay().clear_login_browser_data()).await
}

#[tauri::command]
async fn get_youtube_cookie_status<R: Runtime>(app: AppHandle<R>) -> Result<YoutubeCookieStatus> {
    run_blocking(move || app.downplay().get_youtube_cookie_status()).await
}

#[tauri::command]
async fn sign_out_youtube<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    run_blocking(move || app.downplay().sign_out_youtube()).await
}

#[tauri::command]
async fn get_connected_sites<R: Runtime>(app: AppHandle<R>) -> Result<ConnectedSitesStatus> {
    run_blocking(move || app.downplay().get_connected_sites()).await
}

#[tauri::command]
async fn sign_out_site<R: Runtime>(
    app: AppHandle<R>,
    domain: String,
) -> Result<ConnectedSitesStatus> {
    run_blocking(move || app.downplay().sign_out_site(domain)).await
}

#[tauri::command]
async fn update_playback_state<R: Runtime>(
    app: AppHandle<R>,
    payload: PlaybackStatePayload,
) -> Result<()> {
    run_blocking(move || app.downplay().update_playback_state(payload)).await
}

#[tauri::command]
async fn stop_playback_service<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    run_blocking(move || app.downplay().stop_playback_service()).await
}

#[tauri::command]
async fn share_file<R: Runtime>(app: AppHandle<R>, path: String) -> Result<()> {
    run_blocking(move || {
        let valid_path = validate_share_file_path(&path)?;
        app.downplay().share_file(valid_path)
    })
    .await
}

#[tauri::command]
async fn get_initial_shared_url<R: Runtime>(app: AppHandle<R>) -> Result<InitialSharedUrlResult> {
    run_blocking(move || app.downplay().get_initial_shared_url()).await
}

#[tauri::command]
async fn read_clipboard<R: Runtime>(app: AppHandle<R>) -> Result<ClipboardTextResult> {
    run_blocking(move || app.downplay().read_clipboard()).await
}

#[tauri::command]
async fn get_network_status<R: Runtime>(app: AppHandle<R>) -> Result<NetworkStatus> {
    run_blocking(move || app.downplay().get_network_status()).await
}

#[tauri::command]
async fn set_fullscreen<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
    landscape: Option<bool>,
    orientation: Option<String>,
) -> Result<()> {
    let is_landscape = landscape.unwrap_or(true);
    run_blocking(move || app.downplay().set_fullscreen(enabled, is_landscape, orientation)).await
}

#[tauri::command]
async fn exit_app<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    run_blocking(move || app.downplay().exit_app()).await
}

#[tauri::command]
async fn pick_folder<R: Runtime>(app: AppHandle<R>) -> Result<PickFolderResult> {
    run_blocking(move || {
        let res = app.downplay().pick_folder()?;
        if let Some(ref p) = res.path {
            let trimmed = p.trim();
            if !trimmed.is_empty() {
                let pb = std::fs::canonicalize(trimmed).unwrap_or_else(|_| PathBuf::from(trimmed));
                if let Ok(mut list) = picked_folders().write() {
                    if !list.iter().any(|existing| existing == &pb) {
                        list.push(pb);
                    }
                }
            }
        }
        Ok(res)
    })
    .await
}

#[tauri::command]
async fn open_folder<R: Runtime>(app: AppHandle<R>, path: String) -> Result<()> {
    run_blocking(move || app.downplay().open_folder(path)).await
}

#[tauri::command]
async fn update_download_notification<R: Runtime>(
    app: AppHandle<R>,
    payload: DownloadNotificationPayload,
) -> Result<()> {
    run_blocking(move || app.downplay().update_download_notification(payload)).await
}

#[tauri::command]
async fn enter_pip<R: Runtime>(
    app: AppHandle<R>,
    aspect_w: Option<u32>,
    aspect_h: Option<u32>,
) -> Result<()> {
    let w = aspect_w.unwrap_or(16);
    let h = aspect_h.unwrap_or(9);
    run_blocking(move || app.downplay().enter_pip(w, h)).await
}

#[tauri::command]
async fn set_auto_pip<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<()> {
    run_blocking(move || app.downplay().set_auto_pip(enabled)).await
}

#[tauri::command]
async fn set_status_bar_style<R: Runtime>(app: AppHandle<R>, light: bool) -> Result<()> {
    run_blocking(move || app.downplay().set_status_bar_style(light)).await
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("downplay")
        .invoke_handler(tauri::generate_handler![
            get_public_dirs,
            check_storage_permission,
            request_storage_permission,
            open_login_browser,
            clear_login_browser_data,
            get_youtube_cookie_status,
            sign_out_youtube,
            get_connected_sites,
            sign_out_site,
            update_playback_state,
            stop_playback_service,
            share_file,
            get_initial_shared_url,
            read_clipboard,
            get_network_status,
            set_fullscreen,
            exit_app,
            pick_folder,
            open_folder,
            update_download_notification,
            enter_pip,
            set_auto_pip,
            set_status_bar_style,
        ])
        .setup(|app, api| {
            #[cfg(mobile)]
            let downplay = mobile::init(app, api)?;
            #[cfg(desktop)]
            let downplay = desktop::init(app, api)?;
            app.manage(downplay);
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_login_browser_request_enforces_provider_and_https_hosts() {
        assert!(validate_login_browser_request(
            "youtube",
            "https://accounts.google.com/ServiceLogin?service=youtube"
        )
        .is_ok());
        assert!(validate_login_browser_request(
            "spotify",
            "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
        )
        .is_ok());
        assert!(validate_login_browser_request(
            "amazon",
            "https://music.amazon.es/playlists/B08ABC123"
        )
        .is_ok());
        assert!(validate_login_browser_request(
            "apple",
            "https://music.apple.com/us/playlist/test/pl.123"
        )
        .is_ok());

        assert!(validate_login_browser_request("youtube", "http://www.youtube.com/").is_err());
        assert!(validate_login_browser_request("youtube", "https://evil.example.com/").is_err());
        assert!(validate_login_browser_request("spotify", "https://accounts.google.com/").is_err());
        assert!(validate_login_browser_request("unknown", "https://www.youtube.com/").is_err());
        assert!(validate_login_browser_request("youtube", "https://127.0.0.1/").is_err());
        assert!(validate_login_browser_request("youtube", "https://user:pass@www.youtube.com/").is_err());
    }

    #[test]
    fn validate_share_file_path_rejects_traversal_and_non_media_extensions() {
        assert!(validate_share_file_path("/storage/emulated/0/Music/Down-Play/song.mp3").is_ok());
        assert!(validate_share_file_path("/storage/emulated/0/Movies/Down-Play/clip.MP4").is_ok());
        assert!(validate_share_file_path("").is_err());
        assert!(validate_share_file_path("/storage/emulated/0/../data/cookies.mp3").is_err());
        assert!(validate_share_file_path("/data/user/0/app/files/cookies/youtube_cookies.txt").is_err());
        assert!(validate_share_file_path("/storage/emulated/0/Download/update.apk").is_err());
    }
}
