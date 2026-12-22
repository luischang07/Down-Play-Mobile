use tauri::{
    AppHandle, Manager, Runtime,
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

#[tauri::command]
async fn get_public_dirs<R: Runtime>(app: AppHandle<R>) -> Result<PublicDirsResult> {
    app.downplay().get_public_dirs()
}

#[tauri::command]
async fn check_storage_permission<R: Runtime>(app: AppHandle<R>) -> Result<StoragePermissionStatus> {
    app.downplay().check_storage_permission()
}

#[tauri::command]
async fn request_storage_permission<R: Runtime>(app: AppHandle<R>) -> Result<StoragePermissionStatus> {
    app.downplay().request_storage_permission()
}

#[tauri::command]
async fn open_login_browser<R: Runtime>(
    app: AppHandle<R>,
    provider: String,
    url: String,
) -> Result<LoginBrowserResult> {
    app.downplay()
        .open_login_browser(LoginBrowserArgs { provider, url })
}

#[tauri::command]
async fn clear_login_browser_data<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.downplay().clear_login_browser_data()
}

#[tauri::command]
async fn get_youtube_cookie_status<R: Runtime>(app: AppHandle<R>) -> Result<YoutubeCookieStatus> {
    app.downplay().get_youtube_cookie_status()
}

#[tauri::command]
async fn sign_out_youtube<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.downplay().sign_out_youtube()
}

#[tauri::command]
async fn update_playback_state<R: Runtime>(
    app: AppHandle<R>,
    payload: PlaybackStatePayload,
) -> Result<()> {
    app.downplay().update_playback_state(payload)
}

#[tauri::command]
async fn stop_playback_service<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.downplay().stop_playback_service()
}

#[tauri::command]
async fn share_file<R: Runtime>(app: AppHandle<R>, path: String) -> Result<()> {
    app.downplay().share_file(path)
}

#[tauri::command]
async fn install_apk<R: Runtime>(app: AppHandle<R>, path: String) -> Result<()> {
    app.downplay().install_apk(path)
}

#[tauri::command]
async fn get_initial_shared_url<R: Runtime>(app: AppHandle<R>) -> Result<InitialSharedUrlResult> {
    app.downplay().get_initial_shared_url()
}

#[tauri::command]
async fn read_clipboard<R: Runtime>(app: AppHandle<R>) -> Result<ClipboardTextResult> {
    app.downplay().read_clipboard()
}

#[tauri::command]
async fn get_network_status<R: Runtime>(app: AppHandle<R>) -> Result<NetworkStatus> {
    app.downplay().get_network_status()
}

#[tauri::command]
async fn set_fullscreen<R: Runtime>(
    app: AppHandle<R>,
    enabled: bool,
    landscape: Option<bool>,
) -> Result<()> {
    app.downplay()
        .set_fullscreen(enabled, landscape.unwrap_or(true))
}

#[tauri::command]
async fn exit_app<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.downplay().exit_app()
}

#[tauri::command]
async fn pick_folder<R: Runtime>(app: AppHandle<R>) -> Result<PickFolderResult> {
    app.downplay().pick_folder()
}

#[tauri::command]
async fn open_folder<R: Runtime>(app: AppHandle<R>, path: String) -> Result<()> {
    app.downplay().open_folder(path)
}

#[tauri::command]
async fn update_download_notification<R: Runtime>(
    app: AppHandle<R>,
    payload: DownloadNotificationPayload,
) -> Result<()> {
    app.downplay().update_download_notification(payload)
}

#[tauri::command]
async fn enter_pip<R: Runtime>(
    app: AppHandle<R>,
    aspect_w: Option<u32>,
    aspect_h: Option<u32>,
) -> Result<()> {
    app.downplay()
        .enter_pip(aspect_w.unwrap_or(16), aspect_h.unwrap_or(9))
}

#[tauri::command]
async fn set_auto_pip<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<()> {
    app.downplay().set_auto_pip(enabled)
}

#[tauri::command]
async fn set_status_bar_style<R: Runtime>(app: AppHandle<R>, light: bool) -> Result<()> {
    app.downplay().set_status_bar_style(light)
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
            update_playback_state,
            stop_playback_service,
            share_file,
            install_apk,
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
