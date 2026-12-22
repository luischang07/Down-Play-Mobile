pub mod application;
pub mod delivery;
pub mod engine;
pub mod infrastructure;

pub use application::{downloader, lyrics, playlist_import};
pub use infrastructure::media_protocol;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    delivery::tauri::run();
}
