const COMMANDS: &[&str] = &[
    "get_public_dirs",
    "check_storage_permission",
    "request_storage_permission",
    "open_login_browser",
    "clear_login_browser_data",
    "get_youtube_cookie_status",
    "sign_out_youtube",
    "get_connected_sites",
    "sign_out_site",
    "update_playback_state",
    "stop_playback_service",
    "share_file",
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
