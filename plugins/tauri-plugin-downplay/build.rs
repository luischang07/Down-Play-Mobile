const COMMANDS: &[&str] = &[
    "ytdlp_exec",
    "ytdlp_cancel",
    "ytdlp_update",
    "ytdlp_version",
    "ffmpeg_exec",
    "publish_media",
    "delete_media",
    "get_public_dirs",
    "check_storage_permission",
    "request_storage_permission",
    "open_login_browser",
    "clear_login_browser_data",
    "get_youtube_cookie_status",
    "sign_out_youtube",
    "update_playback_state",
    "stop_playback_service",
    "share_file",
    "install_apk",
    "get_initial_shared_url",
    "read_clipboard",
    "get_network_status",
    "set_fullscreen",
    "exit_app",
    "pick_folder",
    "open_folder",
    "update_download_notification",
    "enter_pip",
    "set_auto_pip",
    "set_status_bar_style",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
