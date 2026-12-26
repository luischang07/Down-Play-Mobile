use crate::application::{downloader, lyrics, playlist_import};
use crate::engine;
use crate::infrastructure::media_protocol;

use downloader::{CachedThumbStatus, DownloadOptions, EngineStatus, VideoMetadata};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_downplay::DownPlayExt;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LibraryThumbUpdate {
    pub file_path: String,
    pub thumbnail: String,
}

static THUMB_JOB_GENERATION: AtomicU64 = AtomicU64::new(0);

fn audio_id3_cache() -> &'static Mutex<HashMap<(String, u64, u64), (Option<String>, bool)>> {
    static CACHE: OnceLock<Mutex<HashMap<(String, u64, u64), (Option<String>, bool)>>> =
        OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn get_cached_audio_id3_info(
    path: &Path,
    clean_title: &str,
    size_bytes: u64,
    created_at: u64,
) -> (Option<String>, bool) {
    let key = (path.to_string_lossy().to_string(), size_bytes, created_at);
    if let Ok(guard) = audio_id3_cache().lock() {
        if let Some(cached) = guard.get(&key) {
            return cached.clone();
        }
    }
    let scan = lyrics::scan_mp3_id3_metadata(path, false);
    let resolved_artist = scan
        .artist
        .or_else(|| lyrics::infer_artist_from_stem(clean_title));
    let result = (resolved_artist, scan.has_embedded_lyrics);
    if let Ok(mut guard) = audio_id3_cache().lock() {
        if guard.len() > 8192 {
            guard.clear();
        }
        guard.insert(key, result.clone());
    }
    result
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryScanItem {
    pub id: String,
    pub title: String,
    pub file_name: String,
    pub file_path: String,
    pub thumbnail: String,
    pub format: String,
    pub quality: String,
    pub ext: String,
    pub size_bytes: u64,
    pub created_at: u64,
    pub folder_name: Option<String>,
    pub artist: Option<String>,
    pub playlist_index: Option<u32>,
    pub has_lyrics: Option<bool>,
}

#[tauri::command]
async fn get_video_info(
    app: AppHandle,
    url: String,
    no_playlist: Option<bool>,
    cookies_browser: Option<String>,
    cookies_file: Option<String>,
) -> Result<VideoMetadata, String> {
    downloader::fetch_info(
        &app,
        &url,
        no_playlist.unwrap_or(false),
        cookies_browser.as_deref(),
        cookies_file.as_deref(),
    )
    .await
}

#[tauri::command]
async fn start_download(
    app: AppHandle,
    options: DownloadOptions,
) -> Result<serde_json::Value, String> {
    downloader::validate_http_url(&options.url)?;
    downloader::start_download(app, options);
    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command]
async fn cancel_download(app: AppHandle, task_id: String) -> Result<serde_json::Value, String> {
    let killed = tauri::async_runtime::spawn_blocking(move || {
        downloader::cancel_download_task(&app, &task_id)
    })
    .await
    .unwrap_or(false);
    Ok(serde_json::json!({ "cancelled": true, "killedProcess": killed }))
}

#[tauri::command]
fn pause_download(app: AppHandle, task_id: String) -> bool {
    downloader::pause_download_task(&app, &task_id)
}

#[tauri::command]
async fn get_engine_status(app: AppHandle) -> Result<EngineStatus, String> {
    Ok(downloader::get_engine_status(&app).await)
}

#[tauri::command]
async fn test_cookies(
    app: AppHandle,
    cookies_browser: Option<String>,
    cookies_file: Option<String>,
) -> Result<downloader::CookieTestResult, String> {
    Ok(downloader::test_cookies(&app, cookies_browser.as_deref(), cookies_file.as_deref()).await)
}

#[tauri::command]
async fn check_app_update() -> Result<Option<crate::application::app_update::AppUpdateInfo>, String> {
    crate::application::app_update::check(env!("CARGO_PKG_VERSION")).await
}

#[tauri::command]
async fn download_and_install_app_update(
    app: AppHandle,
    url: String,
    version: String,
) -> Result<(), String> {
    let path = crate::application::app_update::download(&app, &url, &version).await?;
    let path = path.to_string_lossy().to_string();
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || handle.downplay().install_apk(path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_default_dir(app: AppHandle) -> Result<String, String> {
    if let Ok(dirs) = app.downplay().get_public_dirs() {
        if !dirs.music_dir.is_empty() {
            let _ = media_protocol::register_existing_root(Path::new(&dirs.music_dir));
        }
        if !dirs.private_dir.is_empty() {
            let _ = media_protocol::register_app_media_root(Path::new(&dirs.private_dir));
        }
        if !dirs.movies_dir.is_empty() {
            let _ = media_protocol::register_existing_root(Path::new(&dirs.movies_dir));
            return Ok(dirs.movies_dir);
        }
        if !dirs.private_dir.is_empty() {
            return Ok(dirs.private_dir);
        }
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo obtener la carpeta de descargas: {e}"))?;
    let _ = media_protocol::ensure_and_register_root(&dir);
    Ok(dir.to_string_lossy().to_string())
}

struct PendingThumbJob {
    index: usize,
    path: PathBuf,
    is_video: bool,
    size_bytes: u64,
    created_at: u64,
}

fn collect_media_from_dir(
    dir: &Path,
    items: &mut Vec<LibraryScanItem>,
    thumb_jobs: &mut Vec<PendingThumbJob>,
    max_depth: u8,
    subfolder_name: Option<&str>,
    lyrics_cache_dir: Option<&Path>,
    orders_cache_dir: Option<&Path>,
) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };

    let mut image_stems: HashMap<String, (u8, PathBuf)> = HashMap::new();
    let mut lrc_stems: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut media_entries: Vec<(PathBuf, std::fs::DirEntry, bool, String)> = Vec::new();

    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        if file_type.is_dir() && max_depth > 0 {
            let safe_name = path
                .file_name()
                .and_then(|s| s.to_str())
                .is_some_and(|n| !n.starts_with('.') && !n.eq_ignore_ascii_case("appdata"));
            if safe_name
                && (media_protocol::is_safe_user_dir(&path)
                    || media_protocol::canonicalize_within_allowed_roots(&path).is_some())
            {
                let child_folder = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_string());
                collect_media_from_dir(
                    &path,
                    items,
                    thumb_jobs,
                    max_depth - 1,
                    child_folder.as_deref().or(subfolder_name),
                    lyrics_cache_dir,
                    orders_cache_dir,
                );
            }
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        if path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(downloader::is_temp_media_file)
        {
            continue;
        }
        let ext_lower = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();

        if ext_lower == "lrc" {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                lrc_stems.insert(stem.to_string());
            }
            continue;
        }

        if let Some(rank) = match ext_lower.as_str() {
            "jpg" => Some(0u8),
            "jpeg" => Some(1),
            "png" => Some(2),
            "webp" => Some(3),
            _ => None,
        } {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                let key = stem.to_string();
                let replace = image_stems.get(&key).map(|(r, _)| rank < *r).unwrap_or(true);
                if replace {
                    image_stems.insert(key, (rank, path));
                }
            }
            continue;
        }

        let is_video = media_protocol::is_video_ext(&ext_lower);
        let is_audio = media_protocol::is_audio_ext(&ext_lower);
        if !is_video && !is_audio {
            continue;
        }
        media_entries.push((path, entry, is_video, ext_lower));
    }

    let order_map = downloader::load_playlist_order_map_with_cache(dir, orders_cache_dir);
    for (path, entry, is_video, ext_lower) in media_entries {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let created_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let clean_title = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_string();
        let file_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_string();

        let thumb_url = image_stems
            .get(&clean_title)
            .map(|(_, img_path)| media_protocol::to_local_media_url(img_path))
            .unwrap_or_default();

        let needs_thumb = thumb_url.is_empty();
        let item_idx = items.len();

        let ext_upper = ext_lower.to_uppercase();
        let size_bytes = meta.len();
        let (artist, embedded_lyrics) = if !is_video {
            get_cached_audio_id3_info(&path, &clean_title, size_bytes, created_at)
        } else {
            (None, false)
        };
        let playlist_index = order_map.get(&file_name.to_lowercase()).copied();
        let has_lyrics = if is_video {
            None
        } else {
            let found = lrc_stems.contains(&clean_title)
                || embedded_lyrics
                || lyrics_cache_dir
                    .and_then(|d| {
                        lyrics::read_cached_lrc_path(d, &path).or_else(|| {
                            std::fs::canonicalize(&path)
                                .ok()
                                .and_then(|c| lyrics::read_cached_lrc_path(d, &c))
                        })
                    })
                    .is_some();
            Some(found)
        };
        items.push(LibraryScanItem {
            id: format!("local_{created_at}_{item_idx}"),
            title: clean_title,
            file_name,
            file_path: path.to_string_lossy().to_string(),
            thumbnail: thumb_url,
            format: if is_video { "video" } else { "audio" }.to_string(),
            quality: if is_video {
                ext_upper.clone()
            } else {
                "Audio".to_string()
            },
            ext: ext_upper,
            size_bytes,
            created_at,
            folder_name: subfolder_name.map(|s| s.to_string()),
            artist,
            playlist_index,
            has_lyrics,
        });
        if needs_thumb {
            thumb_jobs.push(PendingThumbJob {
                index: item_idx,
                path,
                is_video,
                size_bytes,
                created_at,
            });
        }
    }
}

fn persistent_lyrics_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_local_data_dir()
        .or_else(|_| app.path().app_cache_dir())
        .ok()
        .map(|d| d.join("lyrics"))
}

fn persistent_thumbs_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_local_data_dir()
        .or_else(|_| app.path().app_cache_dir())
        .ok()
        .map(|d| d.join("thumbs"))
}

fn register_validated_scan_root(app: &AppHandle, dir: &Path) -> Result<PathBuf, String> {
    if std::fs::symlink_metadata(dir)
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Directorio simbólico no permitido.".to_string());
    }

    #[cfg(target_os = "android")]
    {
        let canonical = std::fs::canonicalize(dir)
            .map_err(|_| "El directorio seleccionado no existe o no es accesible.".to_string())?;
        if !canonical.is_dir() {
            return Err("El directorio seleccionado no es válido.".to_string());
        }

        let pub_dirs = app.downplay().get_public_dirs().ok();
        if let Some(ref pd) = pub_dirs {
            if !pd.private_dir.is_empty() {
                if let Ok(priv_can) = std::fs::canonicalize(&pd.private_dir) {
                    if canonical.starts_with(&priv_can) {
                        return media_protocol::register_app_media_root(&canonical);
                    }
                }
            }
        }

        if !media_protocol::is_safe_user_dir(dir) || !media_protocol::is_safe_user_dir(&canonical) {
            return Err("Directorio no permitido por política de seguridad.".to_string());
        }

        let in_allowed_storage = canonical.starts_with(Path::new("/storage/emulated/0"))
            || canonical.starts_with(Path::new("/sdcard"))
            || tauri_plugin_downplay::is_picked_folder(&canonical)
            || pub_dirs.as_ref().is_some_and(|pd| {
                (!pd.music_dir.is_empty()
                    && std::fs::canonicalize(&pd.music_dir)
                        .map(|p| canonical.starts_with(p))
                        .unwrap_or(false))
                    || (!pd.movies_dir.is_empty()
                        && std::fs::canonicalize(&pd.movies_dir)
                            .map(|p| canonical.starts_with(p))
                            .unwrap_or(false))
            });

        if !in_allowed_storage {
            return Err("Directorio fuera de ubicaciones multimedia permitidas.".to_string());
        }
        return media_protocol::register_existing_root(&canonical);
    }

    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        media_protocol::register_existing_root(dir)
    }
}

fn scan_dirs_with_thumbs(app: &AppHandle, dirs: Vec<PathBuf>) -> Vec<LibraryScanItem> {
    let thumbs_cache_dir = persistent_thumbs_dir(app)
        .and_then(|d| media_protocol::register_trusted_internal_root(&d).ok());

    let lyrics_cache_dir = persistent_lyrics_dir(app);
    let orders_cache_dir = downloader::persistent_playlist_orders_dir(app);

    let mut items = Vec::new();
    let mut thumb_jobs = Vec::new();

    for dir in dirs {
        if dir.is_dir() && register_validated_scan_root(app, &dir).is_ok() {
            collect_media_from_dir(
                &dir,
                &mut items,
                &mut thumb_jobs,
                3,
                None,
                lyrics_cache_dir.as_deref(),
                orders_cache_dir.as_deref(),
            );
        }
    }

    let mut remaining_jobs: Vec<PendingThumbJob> = Vec::new();
    if let Some(ref cache_dir) = thumbs_cache_dir {
        for job in thumb_jobs {
            match downloader::check_cached_thumbnail(
                &job.path,
                cache_dir,
                job.is_video,
                job.size_bytes,
                job.created_at,
            ) {
                CachedThumbStatus::Hit(thumb_path) => {
                    if let Some(item) = items.get_mut(job.index) {
                        item.thumbnail = media_protocol::to_local_media_url(&thumb_path);
                    }
                }
                CachedThumbStatus::Miss => {}
                CachedThumbStatus::NeedsExtract => {
                    remaining_jobs.push(job);
                }
            }
        }
    }

    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));

    if !remaining_jobs.is_empty() {
        if let Some(cache_dir) = thumbs_cache_dir {
            let job_gen = THUMB_JOB_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
            let app_bg = app.clone();
            let eng = engine::for_app(&app_bg);
            tokio::task::spawn_blocking(move || {
                let mut batch: Vec<LibraryThumbUpdate> = Vec::with_capacity(8);
                for job in remaining_jobs {
                    if THUMB_JOB_GENERATION.load(Ordering::SeqCst) != job_gen {
                        return;
                    }
                    if let Some(thumb_path) = downloader::extract_or_get_cached_thumbnail(
                        Some(eng.as_ref()),
                        &job.path,
                        &cache_dir,
                        job.is_video,
                        job.size_bytes,
                        job.created_at,
                    ) {
                        batch.push(LibraryThumbUpdate {
                            file_path: job.path.to_string_lossy().to_string(),
                            thumbnail: media_protocol::to_local_media_url(&thumb_path),
                        });
                        if batch.len() >= 8 {
                            let _ = app_bg.emit("library-thumbs-ready", std::mem::take(&mut batch));
                        }
                    }
                }
                if !batch.is_empty() && THUMB_JOB_GENERATION.load(Ordering::SeqCst) == job_gen {
                    let _ = app_bg.emit("library-thumbs-ready", batch);
                }
            });
        }
    }

    items
}

#[tauri::command]
async fn scan_library_folder(app: AppHandle, dir_path: String) -> Vec<LibraryScanItem> {
    let trimmed = dir_path.trim().to_string();
    if trimmed.is_empty() {
        return Vec::new();
    }
    tokio::task::spawn_blocking(move || scan_dirs_with_thumbs(&app, vec![PathBuf::from(trimmed)]))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn scan_android_library(
    app: AppHandle,
    public_storage: bool,
    custom_dir: Option<String>,
) -> Vec<LibraryScanItem> {
    tokio::task::spawn_blocking(move || {
        let mut dirs = Vec::new();
        let pub_dirs = app.downplay().get_public_dirs().ok();
        let clean_custom = custom_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let is_default_downplay_dir = match (clean_custom, pub_dirs.as_ref()) {
            (Some(c), Some(pd)) => {
                c.eq_ignore_ascii_case(&pd.movies_dir)
                    || c.eq_ignore_ascii_case(&pd.music_dir)
                    || c.eq_ignore_ascii_case(&pd.private_dir)
            }
            _ => false,
        };

        if let Some(custom) = clean_custom {
            if !is_default_downplay_dir {
                let p = PathBuf::from(custom);
                return scan_dirs_with_thumbs(&app, vec![p]);
            }
        }

        if let Some(pd) = pub_dirs {
            if public_storage {
                if !pd.music_dir.is_empty() {
                    dirs.push(PathBuf::from(pd.music_dir));
                }
                if !pd.movies_dir.is_empty() {
                    dirs.push(PathBuf::from(pd.movies_dir));
                }
            } else if !pd.private_dir.is_empty() {
                let p = PathBuf::from(pd.private_dir);
                let _ = media_protocol::register_app_media_root(&p);
                dirs.push(p);
            }
        }
        scan_dirs_with_thumbs(&app, dirs)
    })
    .await
    .unwrap_or_default()
}

const MAX_PLAYLIST_ORDER_JSON_BYTES: usize = 512 * 1024;

#[tauri::command]
async fn get_playlist_order_json(app: AppHandle, dir_path: String) -> Result<String, String> {
    let trimmed = dir_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Missing directory path".to_string());
    }
    let orders_cache_dir = downloader::persistent_playlist_orders_dir(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let dir = Path::new(&trimmed);
        if std::fs::symlink_metadata(dir)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err("Symlink directory not allowed".to_string());
        }
        let canonical_dir = media_protocol::canonicalize_within_allowed_roots(dir)
            .ok_or_else(|| "Directory outside allowed roots".to_string())?;
        let order_path = canonical_dir.join(downloader::PLAYLIST_ORDER_FILE);
        if let Ok(meta) = std::fs::symlink_metadata(&order_path) {
            if meta.file_type().is_symlink() {
                return Err("Symlink playlist order file not allowed".to_string());
            }
            if meta.len() > MAX_PLAYLIST_ORDER_JSON_BYTES as u64 {
                return Err("Playlist order file exceeds size limit".to_string());
            }
        }
        let map =
            downloader::load_playlist_order_map_with_cache(&canonical_dir, orders_cache_dir.as_deref());
        if map.is_empty() {
            Ok("{}".to_string())
        } else {
            Ok(downloader::format_playlist_order_json(&map))
        }
    })
    .await
    .map_err(|e| format!("Failed to read playlist order: {e}"))?
}

#[tauri::command]
async fn save_playlist_order_json(
    app: AppHandle,
    dir_path: String,
    json: String,
) -> Result<(), String> {
    let trimmed = dir_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Missing directory path".to_string());
    }
    if json.len() > MAX_PLAYLIST_ORDER_JSON_BYTES {
        return Err("Playlist order payload exceeds 512 KB limit".to_string());
    }
    let parsed: HashMap<String, u32> = serde_json::from_str(&json)
        .map_err(|_| "Invalid playlist order JSON".to_string())?;
    let orders_cache_dir = downloader::persistent_playlist_orders_dir(&app);

    tauri::async_runtime::spawn_blocking(move || {
        let dir = Path::new(&trimmed);
        if std::fs::symlink_metadata(dir)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err("Symlink directory not allowed".to_string());
        }
        let canonical_dir = media_protocol::canonicalize_within_allowed_roots(dir)
            .ok_or_else(|| "Directory outside allowed roots".to_string())?;
        let order_path = canonical_dir.join(downloader::PLAYLIST_ORDER_FILE);
        if let Ok(meta) = std::fs::symlink_metadata(&order_path) {
            if meta.file_type().is_symlink() {
                return Err("Symlink playlist order file not allowed".to_string());
            }
        }
        downloader::write_playlist_order_map_with_cache(
            &canonical_dir,
            &parsed,
            orders_cache_dir.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Failed to save playlist order: {e}"))?
}

#[tauri::command]
async fn update_yt_dlp(app: AppHandle) -> Result<String, String> {
    let res = downloader::update_yt_dlp(&app).await;
    if res.is_ok() {
        let _ = app.emit("engine-status-updated", ());
    }
    res
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarSubtitleTrack {
    pub lang: String,
    pub url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarMediaInfo {
    pub subtitles: Vec<SidecarSubtitleTrack>,
    pub lrc_text: Option<String>,
}

#[tauri::command]
async fn find_sidecar_media(app: AppHandle, file_path: String) -> Result<SidecarMediaInfo, String> {
    let lyrics_data_dir = persistent_lyrics_dir(&app);
    let legacy_lyrics_cache_dir = app.path().app_cache_dir().ok().map(|d| d.join("lyrics"));
    let subs_cache_opt = app.path().app_cache_dir().ok().map(|d| d.join("subtitles"));
    let eng = engine::for_app(&app);

    tauri::async_runtime::spawn_blocking(move || {
        let raw = PathBuf::from(&file_path);
        let canonical = media_protocol::canonicalize_within_allowed_roots(&raw)
            .ok_or_else(|| "Archivo fuera de carpetas permitidas.".to_string())?;
        let mut sidecars = lyrics::discover_sidecars(&canonical);

        let ext = canonical
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or_default();

        if sidecars.subtitles.is_empty() && media_protocol::is_video_ext(ext) {
            if let Some(ref subs_cache) = subs_cache_opt {
                if media_protocol::register_trusted_internal_root(subs_cache).is_ok() {
                    let extracted =
                        lyrics::extract_embedded_subtitles_to_cache(eng.as_ref(), &canonical, subs_cache);
                    if !extracted.is_empty() {
                        sidecars.subtitles = extracted;
                    }
                }
            }
        }

        let subtitles = sidecars
            .subtitles
            .into_iter()
            .map(|(lang, path)| SidecarSubtitleTrack {
                lang,
                url: media_protocol::to_local_media_url(&path),
            })
            .collect();

        let is_audio = media_protocol::is_audio_ext(ext);
        let lrc_text = if let Some(manual_text) = lyrics_data_dir
            .as_deref()
            .and_then(|d| {
                lyrics::read_manual_lrc_path(d, &canonical)
                    .or_else(|| lyrics::read_manual_lrc_path(d, &raw))
            })
            .and_then(|p| std::fs::read_to_string(p).ok())
        {
            Some(manual_text)
        } else if let Some(lrc_path) = sidecars.lrc {
            std::fs::read_to_string(lrc_path).ok()
        } else {
            (if is_audio {
                lyrics::read_embedded_audio_lyrics(Some(eng.as_ref()), &canonical)
            } else {
                None
            })
            .or_else(|| {
                lyrics_data_dir
                    .as_deref()
                    .and_then(|d| lyrics::read_cached_lrc_path(d, &canonical))
                    .and_then(|p| std::fs::read_to_string(p).ok())
            })
            .or_else(|| {
                legacy_lyrics_cache_dir
                    .as_deref()
                    .and_then(|d| lyrics::read_cached_lrc_path(d, &canonical))
                    .and_then(|p| std::fs::read_to_string(p).ok())
            })
        };

        Ok(SidecarMediaInfo { subtitles, lrc_text })
    })
    .await
    .map_err(|e| format!("Error al buscar subtítulos/letras: {e}"))?
}

#[tauri::command]
async fn move_media_file(file_path: String, target_folder: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let raw_file = Path::new(&file_path);
        let raw_folder = Path::new(&target_folder);
        if std::fs::symlink_metadata(raw_file)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false)
            || std::fs::symlink_metadata(raw_folder)
                .map(|m| m.file_type().is_symlink())
                .unwrap_or(false)
        {
            return Err("No se permiten enlaces simbólicos.".to_string());
        }
        let canonical_file = media_protocol::canonicalize_within_allowed_roots(raw_file)
            .ok_or_else(|| "Archivo fuera de carpetas permitidas.".to_string())?;
        let canonical_folder = media_protocol::canonicalize_within_allowed_roots(raw_folder)
            .ok_or_else(|| "Carpeta de destino fuera de directorios permitidos.".to_string())?;
        if !media_protocol::is_playable_media_ext(&canonical_file) {
            return Err("Tipo de archivo no permitido.".to_string());
        }
        let moved = media_protocol::move_media_file_to_dir(&canonical_file, &canonical_folder)?;
        Ok(moved.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Error al mover archivo: {e}"))?
}

#[tauri::command]
async fn delete_media_file(app: AppHandle, file_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let raw = PathBuf::from(&file_path);
        let canonical = media_protocol::canonicalize_within_allowed_roots(&raw)
            .ok_or_else(|| "Archivo fuera de carpetas permitidas.".to_string())?;
        if !canonical.is_file() {
            return Err("El archivo no existe.".to_string());
        }

        let mut to_delete = vec![canonical.to_string_lossy().to_string()];
        let sidecars = lyrics::discover_sidecars(&canonical);
        for (_lang, sub_path) in sidecars.subtitles {
            to_delete.push(sub_path.to_string_lossy().to_string());
        }
        if let Some(lrc_path) = sidecars.lrc {
            to_delete.push(lrc_path.to_string_lossy().to_string());
        }
        if let (Some(parent), Some(stem)) = (canonical.parent(), canonical.file_stem()) {
            for ext in ["jpg", "jpeg", "png", "webp"] {
                let img_cand = parent.join(format!("{}.{ext}", stem.to_string_lossy()));
                if img_cand.is_file() {
                    to_delete.push(img_cand.to_string_lossy().to_string());
                }
            }
        }

        let orders_cache_dir = downloader::persistent_playlist_orders_dir(&app);
        downloader::remove_playlist_order_entry_with_cache(&canonical, orders_cache_dir.as_deref());
        app.downplay()
            .delete_media(to_delete)
            .map(|_| ())
            .map_err(|e| format!("No se pudo eliminar el archivo: {e}"))
    })
    .await
    .map_err(|e| format!("Error al eliminar archivo: {e}"))?
}

#[tauri::command]
async fn delete_media_folder(app: AppHandle, folder_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let raw = PathBuf::from(&folder_path);
        let canonical = media_protocol::canonicalize_deletable_subdir(&raw)
            .ok_or_else(|| "Carpeta fuera de directorios permitidos o protegida.".to_string())?;
        if !canonical.is_dir() {
            return Err("La carpeta no existe.".to_string());
        }
        let mut files = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&canonical) {
            for entry in entries.flatten() {
                if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                    files.push(entry.path().to_string_lossy().to_string());
                }
            }
        }
        if !files.is_empty() {
            app.downplay()
                .delete_media(files)
                .map_err(|e| format!("No se pudieron eliminar los archivos de la carpeta: {e}"))?;
        }
        let orders_cache_dir = downloader::persistent_playlist_orders_dir(&app);
        downloader::remove_playlist_order_cache_for_dir(&canonical, orders_cache_dir.as_deref());
        if canonical.exists() {
            std::fs::remove_dir_all(&canonical)
                .map_err(|e| format!("No se pudo eliminar la carpeta: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Error al eliminar carpeta: {e}"))?
}

#[tauri::command]
async fn search_lyrics_candidates(
    query: String,
    artist_name: Option<String>,
) -> Result<Vec<lyrics::LyricsSearchCandidate>, String> {
    lyrics::search_lrclib_candidates(&query, artist_name.as_deref()).await
}

#[tauri::command]
async fn translate_lyrics(lines: Vec<String>, target_lang: String) -> Result<Vec<String>, String> {
    lyrics::translate_lyrics_lines(&lines, &target_lang).await
}

#[tauri::command]
async fn save_manual_lyrics_for_file(
    app: AppHandle,
    file_path: String,
    lrc_content: String,
) -> Result<(), String> {
    let lyrics_cache_dir = persistent_lyrics_dir(&app);
    let eng = engine::for_app(&app);
    let app_write = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let raw = PathBuf::from(&file_path);
        let canonical = media_protocol::canonicalize_within_allowed_roots(&raw)
            .ok_or_else(|| "Archivo fuera de carpetas permitidas.".to_string())?;
        let overwrite = |target: &Path, temp: &Path| -> bool {
            app_write
                .downplay()
                .overwrite_media(tauri_plugin_downplay::OverwriteMediaArgs {
                    target_path: target.to_string_lossy().to_string(),
                    temp_path: temp.to_string_lossy().to_string(),
                })
                .map(|r| r.overwritten)
                .unwrap_or(false)
        };
        let is_audio = canonical
            .extension()
            .and_then(|e| e.to_str())
            .map(media_protocol::is_audio_ext)
            .unwrap_or(false);
        lyrics::save_manual_lyrics_for_file_with_overwrite(
            &canonical,
            &lrc_content,
            if is_audio { Some(eng.as_ref()) } else { None },
            lyrics_cache_dir.as_deref(),
            if is_audio { Some(&overwrite) } else { None },
        )
        .map(|_| ())
        .ok_or_else(|| "No se pudieron guardar las letras.".to_string())
    })
    .await
    .map_err(|e| format!("Error al guardar letras: {e}"))?
}

#[tauri::command]
async fn fetch_lyrics_for_file(
    app: AppHandle,
    file_path: String,
    title: Option<String>,
    artist: Option<String>,
    duration_secs: Option<f64>,
) -> Result<bool, String> {
    let eng = engine::for_app(&app);
    let eng_tags = std::sync::Arc::clone(&eng);
    let (canonical, inferred_track, inferred_artist, tag_title, tag_artist) =
        tauri::async_runtime::spawn_blocking(move || {
            let raw = PathBuf::from(&file_path);
            let canonical = media_protocol::canonicalize_within_allowed_roots(&raw)
                .ok_or_else(|| "Archivo fuera de carpetas permitidas.".to_string())?;
            let stem = canonical
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_string();
            let (inferred_track, inferred_artist) = lyrics::infer_track_artist_from_stem(&stem);
            let (tag_title, tag_artist) =
                lyrics::read_embedded_audio_tags(eng_tags.as_ref(), &canonical)
                    .unwrap_or((None, None));
            Ok::<_, String>((canonical, inferred_track, inferred_artist, tag_title, tag_artist))
        })
        .await
        .map_err(|e| format!("Error al leer archivo de audio: {e}"))??;

    let clean_title = title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or(tag_title)
        .unwrap_or(inferred_track);
    let clean_artist = artist
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or(tag_artist)
        .unwrap_or(inferred_artist);

    if clean_title.trim().is_empty() {
        return Ok(false);
    }

    let is_audio = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(media_protocol::is_audio_ext)
        .unwrap_or(false);
    let lyrics_cache_dir = persistent_lyrics_dir(&app);
    let saved = lyrics::save_auto_lyrics_for_file(
        &canonical,
        &clean_title,
        &clean_artist,
        duration_secs,
        if is_audio { Some(eng.as_ref()) } else { None },
        lyrics_cache_dir.as_deref(),
    )
    .await;

    Ok(saved.is_some())
}

async fn scrape_via_android_webview(
    app: &AppHandle,
    provider: &'static str,
    target_url: String,
) -> Result<playlist_import::ExternalPlaylist, String> {
    let app_handle = app.clone();
    let res = tokio::task::spawn_blocking(move || {
        app_handle.downplay().scrape_playlist(
            tauri_plugin_downplay::ScrapePlaylistArgs {
                provider: provider.to_string(),
                url: target_url,
            },
        )
    })
    .await
    .map_err(|e| format!("WebView scraper task failed: {e}"))?
    .map_err(|e| format!("WebView scraper error: {e}"))?;

    if let Some(json) = res.scraped_json {
        return playlist_import::parse_webview_payload(&json, provider);
    }
    Err(res.error.unwrap_or_else(|| match provider {
        "spotify" => "ERR_SPOTIFY_PRIVATE_OR_EMPTY".to_string(),
        "apple" => "ERR_APPLE_EMPTY".to_string(),
        _ => "ERR_AMAZON_EMPTY_PLAYLIST".to_string(),
    }))
}

#[tauri::command]
async fn import_external_playlist(
    app: AppHandle,
    url: String,
) -> Result<playlist_import::ExternalPlaylist, String> {
    let (source, parsed) = playlist_import::validate_external_playlist_url(&url)?;
    if source == "amazon" || source == "spotify" {
        return scrape_via_android_webview(&app, source, parsed.to_string()).await;
    }
    let res = playlist_import::import_external_playlist_url(&url).await;
    if source == "apple" && res.is_err() {
        if let Ok(pl) = scrape_via_android_webview(&app, "apple", parsed.to_string()).await {
            return Ok(pl);
        }
    }
    res
}

#[tauri::command]
fn parse_scraped_playlist(
    json: String,
    source: String,
) -> Result<playlist_import::ExternalPlaylist, String> {
    playlist_import::parse_webview_payload(&json, &source)
}

#[tauri::command]
fn parse_playlist_text(
    content: String,
    file_name: Option<String>,
) -> Result<playlist_import::ExternalPlaylist, String> {
    playlist_import::parse_playlist_text(&content, file_name.as_deref())
}

#[tauri::command]
async fn match_imported_tracks(
    app: AppHandle,
    tracks: Vec<playlist_import::ImportedTrack>,
    mode: String,
    session_id: String,
    cookies_browser: Option<String>,
    cookies_file: Option<String>,
) -> Result<Vec<playlist_import::MatchedTrack>, String> {
    playlist_import::validate_match_tracks_count(tracks.len())?;
    let eng = engine::for_app(&app);
    let results = playlist_import::match_tracks_with_yt_dlp(
        eng,
        tracks,
        &mode,
        session_id.clone(),
        cookies_browser,
        cookies_file,
        move |completed, total, item| {
            let _ = app.emit(
                "import-match-progress",
                playlist_import::MatchProgressPayload {
                    session_id: session_id.clone(),
                    completed,
                    total,
                    item,
                },
            );
        },
    )
    .await;

    Ok(results)
}

#[tauri::command]
fn cancel_playlist_import(session_id: String) -> bool {
    playlist_import::cancel_match_session(&session_id)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_downplay::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("local-media", |_ctx, request, responder| {
            tauri::async_runtime::spawn_blocking(move || {
                let resp = media_protocol::handle_request_sync(request);
                responder.respond(resp);
            });
        })
        .invoke_handler(tauri::generate_handler![
            check_app_update,
            download_and_install_app_update,
            get_video_info,
            start_download,
            cancel_download,
            pause_download,
            get_engine_status,
            test_cookies,
            get_default_dir,
            get_playlist_order_json,
            save_playlist_order_json,
            scan_library_folder,
            scan_android_library,
            update_yt_dlp,
            find_sidecar_media,
            move_media_file,
            delete_media_file,
            delete_media_folder,
            search_lyrics_candidates,
            translate_lyrics,
            save_manual_lyrics_for_file,
            fetch_lyrics_for_file,
            import_external_playlist,
            parse_scraped_playlist,
            parse_playlist_text,
            match_imported_tracks,
            cancel_playlist_import
        ])
        .setup(|app| {
            #[cfg(all(debug_assertions, feature = "dev-log"))]
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(log::LevelFilter::Info)
                    .build(),
            )?;
            // Pre-register media, thumbnail, and subtitle roots before the WebView mounts
            // so a restored minimized player can immediately stream video/audio and thumbnails.
            if let Ok(dirs) = app.handle().downplay().get_public_dirs() {
                for raw in [&dirs.music_dir, &dirs.movies_dir] {
                    if !raw.is_empty() {
                        let _ = media_protocol::register_existing_root(Path::new(raw));
                    }
                }
                if !dirs.private_dir.is_empty() {
                    let _ = media_protocol::register_app_media_root(Path::new(&dirs.private_dir));
                }
            }
            if let Some(thumbs) = persistent_thumbs_dir(app.handle()) {
                let _ = media_protocol::register_trusted_internal_root(&thumbs);
            }
            if let Ok(cache_dir) = app.handle().path().app_cache_dir() {
                let _ = media_protocol::register_trusted_internal_root(&cache_dir.join("thumbs"));
                let _ = media_protocol::register_trusted_internal_root(&cache_dir.join("subtitles"));
            }
            // Auto-update yt-dlp in the background on startup (matching desktop) so fresh
            // installs immediately upgrade past older bundled versions and refresh status.
            let startup_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let _ = downloader::update_yt_dlp(&startup_handle).await;
                let _ = startup_handle.emit("engine-status-updated", ());
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
