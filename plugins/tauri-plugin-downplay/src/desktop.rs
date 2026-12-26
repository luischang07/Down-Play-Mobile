use serde::de::DeserializeOwned;
use tauri::{AppHandle, Runtime, plugin::PluginApi};

use crate::error::{Error, Result};
use crate::models::*;

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> Result<DownPlay<R>> {
    Ok(DownPlay(app.clone()))
}

/// Host/desktop stub so `cargo test` runs on Windows without Android.
pub struct DownPlay<R: Runtime>(AppHandle<R>);

impl<R: Runtime> DownPlay<R> {
    pub fn ytdlp_exec(&self, _payload: YtDlpExecArgs) -> Result<ExecResult> {
        Err(Error::Message("ytdlp_exec requires Android runtime".into()))
    }

    pub fn ytdlp_cancel(&self, _task_id: String) -> Result<YtDlpCancelResult> {
        Ok(YtDlpCancelResult { cancelled: false })
    }

    pub fn ytdlp_update(&self) -> Result<UpdateResult> {
        Err(Error::Message("ytdlp_update requires Android runtime".into()))
    }

    pub fn ytdlp_version(&self) -> Result<VersionResult> {
        Ok(VersionResult {
            version: None,
            ffmpeg_ready: false,
        })
    }

    pub fn ffmpeg_exec(&self, _args: Vec<String>) -> Result<ExecResult> {
        Err(Error::Message("ffmpeg_exec requires Android runtime".into()))
    }

    pub fn publish_media(&self, payload: PublishMediaArgs) -> Result<PublishMediaResult> {
        Ok(PublishMediaResult {
            final_path: payload.temp_path,
        })
    }

    pub fn overwrite_media(&self, payload: OverwriteMediaArgs) -> Result<OverwriteMediaResult> {
        let ok = std::fs::copy(&payload.temp_path, &payload.target_path).is_ok();
        Ok(OverwriteMediaResult { overwritten: ok })
    }

    pub fn delete_media(&self, _paths: Vec<String>) -> Result<DeleteMediaResult> {
        Ok(DeleteMediaResult {
            deleted: false,
            count: 0,
        })
    }

    pub fn get_public_dirs(&self) -> Result<PublicDirsResult> {
        Ok(PublicDirsResult {
            music_dir: String::new(),
            movies_dir: String::new(),
            private_dir: String::new(),
            cache_dir: String::new(),
        })
    }

    pub fn check_storage_permission(&self) -> Result<StoragePermissionStatus> {
        Ok(StoragePermissionStatus {
            granted: true,
            can_request: false,
            sdk_int: 0,
        })
    }

    pub fn request_storage_permission(&self) -> Result<StoragePermissionStatus> {
        self.check_storage_permission()
    }

    pub fn open_login_browser(&self, _payload: LoginBrowserArgs) -> Result<LoginBrowserResult> {
        Err(Error::Message("Login browser requires Android runtime".into()))
    }

    pub fn scrape_playlist(&self, _payload: ScrapePlaylistArgs) -> Result<ScrapePlaylistResult> {
        Err(Error::Message("WebView scraper requires Android runtime".into()))
    }

    pub fn clear_login_browser_data(&self) -> Result<()> {
        Ok(())
    }

    pub fn get_youtube_cookie_status(&self) -> Result<YoutubeCookieStatus> {
        Ok(YoutubeCookieStatus {
            signed_in: false,
            cookies_file: None,
            updated_at_ms: None,
        })
    }

    pub fn sign_out_youtube(&self) -> Result<()> {
        Ok(())
    }

    pub fn get_connected_sites(&self) -> Result<ConnectedSitesStatus> {
        Ok(ConnectedSitesStatus {
            cookies_file: None,
            sites: Vec::new(),
        })
    }

    pub fn sign_out_site(&self, _domain: String) -> Result<ConnectedSitesStatus> {
        Ok(ConnectedSitesStatus {
            cookies_file: None,
            sites: Vec::new(),
        })
    }

    pub fn update_playback_state(&self, _payload: PlaybackStatePayload) -> Result<()> {
        Ok(())
    }

    pub fn stop_playback_service(&self) -> Result<()> {
        Ok(())
    }

    pub fn share_file(&self, _path: String) -> Result<()> {
        Ok(())
    }

    pub fn install_apk(&self, _path: String) -> Result<()> {
        Ok(())
    }

    pub fn get_initial_shared_url(&self) -> Result<InitialSharedUrlResult> {
        Ok(InitialSharedUrlResult { url: None })
    }

    pub fn read_clipboard(&self) -> Result<ClipboardTextResult> {
        Ok(ClipboardTextResult {
            text: String::new(),
        })
    }

    pub fn get_network_status(&self) -> Result<NetworkStatus> {
        Ok(NetworkStatus {
            connected: true,
            is_wifi: true,
            is_metered: false,
        })
    }

    pub fn set_fullscreen(
        &self,
        _enabled: bool,
        _landscape: bool,
        _orientation: Option<String>,
    ) -> Result<()> {
        Ok(())
    }

    pub fn exit_app(&self) -> Result<()> {
        Ok(())
    }

    pub fn pick_folder(&self) -> Result<PickFolderResult> {
        Ok(PickFolderResult { path: None })
    }

    pub fn open_folder(&self, _path: String) -> Result<()> {
        Ok(())
    }

    pub fn update_download_notification(
        &self,
        _payload: DownloadNotificationPayload,
    ) -> Result<()> {
        Ok(())
    }

    pub fn enter_pip(&self, _aspect_w: u32, _aspect_h: u32) -> Result<()> {
        Ok(())
    }

    pub fn set_auto_pip(&self, _enabled: bool) -> Result<()> {
        Ok(())
    }

    pub fn set_status_bar_style(&self, _light: bool) -> Result<()> {
        Ok(())
    }
}
