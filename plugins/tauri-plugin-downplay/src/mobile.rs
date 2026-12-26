use serde::de::DeserializeOwned;
use tauri::{
    AppHandle, Runtime,
    plugin::{PluginApi, PluginHandle},
};

use crate::error::Result;
use crate::models::*;

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> Result<DownPlay<R>> {
    let handle = api.register_android_plugin("com.downplay.plugin", "DownPlayPlugin")?;
    Ok(DownPlay(handle))
}

/// Access to the Android Kotlin plugin commands via Tauri mobile IPC.
pub struct DownPlay<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> DownPlay<R> {
    pub fn ytdlp_exec(&self, payload: YtDlpExecArgs) -> Result<ExecResult> {
        self.0
            .run_mobile_plugin("ytdlpExec", payload)
            .map_err(Into::into)
    }

    pub fn ytdlp_cancel(&self, task_id: String) -> Result<YtDlpCancelResult> {
        self.0
            .run_mobile_plugin("ytdlpCancel", YtDlpCancelArgs { task_id })
            .map_err(Into::into)
    }

    pub fn ytdlp_update(&self) -> Result<UpdateResult> {
        self.0
            .run_mobile_plugin("ytdlpUpdate", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn ytdlp_version(&self) -> Result<VersionResult> {
        self.0
            .run_mobile_plugin("ytdlpVersion", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn ffmpeg_exec(&self, args: Vec<String>) -> Result<ExecResult> {
        self.0
            .run_mobile_plugin("ffmpegExec", FfmpegExecArgs { args })
            .map_err(Into::into)
    }

    pub fn publish_media(&self, payload: PublishMediaArgs) -> Result<PublishMediaResult> {
        self.0
            .run_mobile_plugin("publishMedia", payload)
            .map_err(Into::into)
    }

    pub fn overwrite_media(&self, payload: OverwriteMediaArgs) -> Result<OverwriteMediaResult> {
        self.0
            .run_mobile_plugin("overwriteMedia", payload)
            .map_err(Into::into)
    }

    pub fn delete_media(&self, paths: Vec<String>) -> Result<DeleteMediaResult> {
        self.0
            .run_mobile_plugin("deleteMedia", DeleteMediaArgs { paths })
            .map_err(Into::into)
    }

    pub fn get_public_dirs(&self) -> Result<PublicDirsResult> {
        self.0
            .run_mobile_plugin("getPublicDirs", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn check_storage_permission(&self) -> Result<StoragePermissionStatus> {
        self.0
            .run_mobile_plugin("checkStoragePermission", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn request_storage_permission(&self) -> Result<StoragePermissionStatus> {
        self.0
            .run_mobile_plugin("requestStoragePermission", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn open_login_browser(&self, payload: LoginBrowserArgs) -> Result<LoginBrowserResult> {
        self.0
            .run_mobile_plugin("openLoginBrowser", payload)
            .map_err(Into::into)
    }

    pub fn scrape_playlist(&self, payload: ScrapePlaylistArgs) -> Result<ScrapePlaylistResult> {
        self.0
            .run_mobile_plugin("scrapePlaylist", payload)
            .map_err(Into::into)
    }

    pub fn clear_login_browser_data(&self) -> Result<()> {
        self.0
            .run_mobile_plugin("clearLoginBrowserData", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn get_youtube_cookie_status(&self) -> Result<YoutubeCookieStatus> {
        self.0
            .run_mobile_plugin("getYoutubeCookieStatus", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn sign_out_youtube(&self) -> Result<()> {
        self.0
            .run_mobile_plugin("signOutYoutube", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn get_connected_sites(&self) -> Result<ConnectedSitesStatus> {
        self.0
            .run_mobile_plugin("getConnectedSites", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn sign_out_site(&self, domain: String) -> Result<ConnectedSitesStatus> {
        self.0
            .run_mobile_plugin("signOutSite", SignOutSiteArgs { domain })
            .map_err(Into::into)
    }

    pub fn update_playback_state(&self, payload: PlaybackStatePayload) -> Result<()> {
        self.0
            .run_mobile_plugin("updatePlaybackState", payload)
            .map_err(Into::into)
    }

    pub fn stop_playback_service(&self) -> Result<()> {
        self.0
            .run_mobile_plugin("stopPlaybackService", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn share_file(&self, path: String) -> Result<()> {
        self.0
            .run_mobile_plugin("shareFile", ShareFileArgs { path })
            .map_err(Into::into)
    }

    pub fn install_apk(&self, path: String) -> Result<()> {
        self.0
            .run_mobile_plugin("installApk", InstallApkArgs { path })
            .map_err(Into::into)
    }

    pub fn get_initial_shared_url(&self) -> Result<InitialSharedUrlResult> {
        self.0
            .run_mobile_plugin("getInitialSharedUrl", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn get_network_status(&self) -> Result<NetworkStatus> {
        self.0
            .run_mobile_plugin("getNetworkStatus", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn set_fullscreen(
        &self,
        enabled: bool,
        landscape: bool,
        orientation: Option<String>,
    ) -> Result<()> {
        self.0
            .run_mobile_plugin(
                "setFullscreen",
                serde_json::json!({
                    "enabled": enabled,
                    "landscape": landscape,
                    "orientation": orientation,
                }),
            )
            .map_err(Into::into)
    }

    pub fn exit_app(&self) -> Result<()> {
        self.0
            .run_mobile_plugin("exitApp", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn pick_folder(&self) -> Result<PickFolderResult> {
        self.0
            .run_mobile_plugin("pickFolder", serde_json::json!({}))
            .map_err(Into::into)
    }

    pub fn open_folder(&self, path: String) -> Result<()> {
        self.0
            .run_mobile_plugin("openFolder", ShareFileArgs { path })
            .map_err(Into::into)
    }

    pub fn update_download_notification(
        &self,
        payload: DownloadNotificationPayload,
    ) -> Result<()> {
        self.0
            .run_mobile_plugin("updateDownloadNotification", payload)
            .map_err(Into::into)
    }

    pub fn enter_pip(&self, aspect_w: u32, aspect_h: u32) -> Result<()> {
        self.0
            .run_mobile_plugin(
                "enterPip",
                serde_json::json!({ "aspectW": aspect_w, "aspectH": aspect_h }),
            )
            .map_err(Into::into)
    }

    pub fn set_auto_pip(&self, enabled: bool) -> Result<()> {
        self.0
            .run_mobile_plugin("setAutoPip", serde_json::json!({ "enabled": enabled }))
            .map_err(Into::into)
    }

    pub fn set_status_bar_style(&self, light: bool) -> Result<()> {
        self.0
            .run_mobile_plugin("setStatusBarStyle", serde_json::json!({ "light": light }))
            .map_err(Into::into)
    }

    pub fn read_clipboard(&self) -> Result<ClipboardTextResult> {
        self.0
            .run_mobile_plugin("readClipboard", serde_json::json!({}))
            .map_err(Into::into)
    }
}
