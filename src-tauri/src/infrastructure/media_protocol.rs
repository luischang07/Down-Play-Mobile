use percent_encoding::{NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::{OnceLock, RwLock};
use tauri::http::{Request, Response, StatusCode, header};

pub const MAX_CHUNK_SIZE: u64 = 1024 * 1024; // 1 MB per range chunk
const MAX_NON_RANGE_BYTES: u64 = 4 * 1024 * 1024; // 4 MB cap for non-Range responses

pub const VIDEO_EXTS: &[&str] = &["mp4", "m4v", "webm", "mkv", "mov", "avi"];
pub const AUDIO_EXTS: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus"];
pub const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp"];
pub const SIDECAR_TEXT_EXTS: &[&str] = &["vtt", "lrc"];

pub fn is_video_ext(ext: &str) -> bool {
    VIDEO_EXTS.contains(&ext)
}

pub fn is_audio_ext(ext: &str) -> bool {
    AUDIO_EXTS.contains(&ext)
}

pub fn is_image_ext(ext: &str) -> bool {
    IMAGE_EXTS.contains(&ext)
}

pub const ALLOWED_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    #[cfg(debug_assertions)]
    "http://localhost:5173",
    #[cfg(debug_assertions)]
    "http://127.0.0.1:5173",
    #[cfg(debug_assertions)]
    "http://localhost:4000",
    #[cfg(debug_assertions)]
    "http://127.0.0.1:4000",
];

#[derive(Clone, Debug)]
struct RegisteredRoot {
    path: PathBuf,
    is_internal: bool,
}

static ALLOWED_MEDIA_ROOTS: OnceLock<RwLock<Vec<RegisteredRoot>>> = OnceLock::new();

fn allowed_roots() -> &'static RwLock<Vec<RegisteredRoot>> {
    ALLOWED_MEDIA_ROOTS.get_or_init(|| RwLock::new(Vec::new()))
}

/// Rejects traversal components, non-disk UNC shares, hidden dot-directories, and OS system folders.
pub fn is_safe_user_dir(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty() {
        return false;
    }

    // Reject network UNC paths (allow Rust's `\\?\C:\...` verbatim local disk prefix)
    if (raw.starts_with("\\\\") && !raw.starts_with("\\\\?\\")) || raw.starts_with("//") {
        return false;
    }
    if raw.starts_with("\\\\?\\UNC\\") || raw.starts_with("\\\\?\\unc\\") {
        return false;
    }

    let blocked_top_dirs = [
        "windows",
        "program files",
        "program files (x86)",
        "programdata",
        "system volume information",
        "$recycle.bin",
        "etc",
        "proc",
        "sys",
        "dev",
        "boot",
        "sbin",
    ];

    let blocked_unix_android_top_dirs = [
        "data",
        "system",
        "vendor",
        "apex",
        "product",
        "odm",
    ];

    let mut has_windows_prefix = false;
    let mut first_normal_lower: Option<String> = None;
    let mut normal_index = 0usize;
    for comp in path.components() {
        match comp {
            Component::Prefix(_) => {
                has_windows_prefix = true;
            }
            Component::ParentDir => return false,
            Component::Normal(seg) => {
                let s = seg.to_string_lossy();
                let lower = s.to_lowercase();
                if s.starts_with('.') {
                    return false;
                }
                if lower == "appdata" {
                    return false;
                }
                if normal_index == 0 {
                    if blocked_top_dirs.contains(&lower.as_str()) {
                        return false;
                    }
                    if (cfg!(unix) || !has_windows_prefix)
                        && blocked_unix_android_top_dirs.contains(&lower.as_str())
                    {
                        return false;
                    }
                    first_normal_lower = Some(lower);
                } else if normal_index == 1
                    && (cfg!(unix) || !has_windows_prefix)
                    && first_normal_lower.as_deref() == Some("mnt")
                    && lower == "vendor"
                {
                    return false;
                }
                normal_index += 1;
            }
            _ => {}
        }
    }

    normal_index > 0
}

fn push_registered_root(canonical: PathBuf, is_internal: bool) {
    if let Ok(mut roots) = allowed_roots().write() {
        if let Some(existing) = roots.iter_mut().find(|r| r.path == canonical) {
            if !is_internal {
                existing.is_internal = false;
            }
            return;
        }
        if !is_internal && roots.iter().any(|r| !r.is_internal && canonical.starts_with(&r.path)) {
            return;
        }
        roots.push(RegisteredRoot {
            path: canonical,
            is_internal,
        });
    }
}

pub fn register_existing_root(dir: &Path) -> Result<PathBuf, String> {
    if !is_safe_user_dir(dir) {
        return Err("Directorio no permitido por política de seguridad.".to_string());
    }
    let canonical = std::fs::canonicalize(dir)
        .map_err(|_| "El directorio seleccionado no existe o no es accesible.".to_string())?;
    if !canonical.is_dir() || !is_safe_user_dir(&canonical) {
        return Err("Directorio no permitido por política de seguridad.".to_string());
    }

    push_registered_root(canonical.clone(), false);
    Ok(canonical)
}

pub fn ensure_and_register_root(dir: &Path) -> Result<PathBuf, String> {
    if !is_safe_user_dir(dir) {
        return Err("Directorio de destino no permitido por política de seguridad.".to_string());
    }
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("No se pudo crear la carpeta de destino: {e}"))?;
    register_existing_root(dir)
}

/// Registers an app-owned user media directory (such as Android's `private_dir`) that may live
/// beneath an OS-managed app data path while still disallowing traversal and hidden segments.
pub fn register_app_media_root(dir: &Path) -> Result<PathBuf, String> {
    if dir.to_string_lossy().trim().is_empty() {
        return Err("Directorio no permitido por política de seguridad.".to_string());
    }
    for comp in dir.components() {
        match comp {
            Component::ParentDir => {
                return Err("Directorio no permitido por política de seguridad.".to_string());
            }
            Component::Normal(seg) if seg.to_string_lossy().starts_with('.') => {
                return Err("Directorio no permitido por política de seguridad.".to_string());
            }
            _ => {}
        }
    }
    if let Ok(meta) = std::fs::symlink_metadata(dir) {
        if meta.file_type().is_symlink() {
            return Err("Directorio no permitido por política de seguridad.".to_string());
        }
    }
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("No se pudo crear el directorio multimedia: {e}"))?;
    let canonical = std::fs::canonicalize(dir)
        .map_err(|e| format!("No se pudo resolver el directorio multimedia: {e}"))?;
    if !canonical.is_dir() {
        return Err("Directorio no permitido por política de seguridad.".to_string());
    }
    push_registered_root(canonical.clone(), false);
    Ok(canonical)
}

/// Registers an application-owned internal cache directory (e.g. thumbnail cache under AppData).
pub fn register_trusted_internal_root(dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("No se pudo crear el directorio de caché interno: {e}"))?;
    let canonical = std::fs::canonicalize(dir)
        .map_err(|e| format!("No se pudo resolver el directorio de caché interno: {e}"))?;
    push_registered_root(canonical.clone(), true);
    Ok(canonical)
}

pub fn canonicalize_within_allowed_roots(file_path: &Path) -> Option<PathBuf> {
    let canonical = std::fs::canonicalize(file_path).ok()?;
    let roots = allowed_roots().read().ok()?;
    if roots.iter().any(|root| canonical.starts_with(&root.path)) {
        Some(canonical)
    } else {
        None
    }
}

/// Canonicalizes `dir_path` and ensures it is a strict subdirectory (`canonical != root`)
/// of a registered user (non-internal) media root, and not itself any registered root.
pub fn canonicalize_deletable_subdir(dir_path: &Path) -> Option<PathBuf> {
    if std::fs::symlink_metadata(dir_path)
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(true)
    {
        return None;
    }
    let canonical = std::fs::canonicalize(dir_path).ok()?;
    let roots = allowed_roots().read().ok()?;
    if roots.iter().any(|root| canonical == root.path) {
        return None;
    }
    if roots
        .iter()
        .any(|root| !root.is_internal && canonical != root.path && canonical.starts_with(&root.path))
    {
        Some(canonical)
    } else {
        None
    }
}

pub fn to_local_media_url(file_path: &Path) -> String {
    let encoded = utf8_percent_encode(&file_path.to_string_lossy(), NON_ALPHANUMERIC).to_string();
    #[cfg(any(target_os = "windows", target_os = "android"))]
    {
        format!("http://local-media.localhost/file/{encoded}")
    }
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    {
        format!("local-media://file/{encoded}")
    }
}

pub fn is_playable_media_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
        .is_some_and(|ext| is_video_ext(ext) || is_audio_ext(ext))
}

fn is_image_path_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
        .is_some_and(is_image_ext)
}

fn is_sidecar_text_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
        .is_some_and(|ext| SIDECAR_TEXT_EXTS.contains(&ext))
}

pub fn is_allowed_media_ext(path: &Path) -> bool {
    is_playable_media_ext(path) || is_image_path_ext(path) || is_sidecar_text_ext(path)
}

pub fn mime_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
    {
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("mov") => "video/quicktime",
        Some("avi") => "video/x-msvideo",
        Some("mp3") => "audio/mpeg",
        Some("m4a") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("wav") => "audio/wav",
        Some("flac") => "audio/flac",
        Some("ogg" | "opus") => "audio/ogg",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("vtt") => "text/vtt; charset=utf-8",
        Some("lrc") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn extract_file_path(uri: &tauri::http::Uri) -> Option<PathBuf> {
    let path = uri.path().trim_start_matches('/');
    let encoded_path = path.strip_prefix("file/").unwrap_or(path);
    let decoded = percent_decode_str(encoded_path).decode_utf8().ok()?;
    Some(PathBuf::from(decoded.as_ref()))
}

pub fn parse_range(range_header: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = range_header.strip_prefix("bytes=")?;
    let (start_str, end_str) = spec.split_once('-')?;

    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix.min(MAX_CHUNK_SIZE));
        return Some((start, total.saturating_sub(1)));
    }

    let start: u64 = start_str.parse().ok()?;
    if start >= total {
        return None;
    }
    let max_end = start.saturating_add(MAX_CHUNK_SIZE - 1).min(total - 1);
    let end: u64 = if end_str.is_empty() {
        max_end
    } else {
        end_str.parse::<u64>().ok()?.min(max_end)
    };

    if start > end {
        return None;
    }
    Some((start, end))
}

fn resolve_allowed_origin(request: &Request<Vec<u8>>) -> Result<&'static str, ()> {
    let Some(raw_origin) = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
    else {
        return Ok("http://tauri.localhost");
    };

    ALLOWED_ORIGINS
        .iter()
        .copied()
        .find(|allowed| *allowed == raw_origin)
        .ok_or(())
}

pub fn cache_control_for_path(path: &Path) -> &'static str {
    let is_thumb_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with("thumb_"));
    let in_thumbs_dir = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("thumbs"));
    if is_thumb_name && in_thumbs_dir && is_image_path_ext(path) {
        "private, max-age=86400, immutable"
    } else {
        "no-store"
    }
}

fn cors_builder_with_cache(
    status: StatusCode,
    allowed_origin: &'static str,
    cache_control: &'static str,
) -> tauri::http::response::Builder {
    Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type")
        .header(header::CACHE_CONTROL, cache_control)
        .header(header::VARY, "Origin")
}

fn cors_builder(status: StatusCode, allowed_origin: &'static str) -> tauri::http::response::Builder {
    cors_builder_with_cache(status, allowed_origin, "no-store")
}

pub fn handle_request<R: tauri::Runtime>(
    _ctx: tauri::UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    handle_request_sync(request)
}

pub fn handle_request_sync(request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let Ok(allowed_origin) = resolve_allowed_origin(&request) else {
        return Response::builder()
            .status(StatusCode::FORBIDDEN)
            .body(b"Forbidden origin".to_vec())
            .unwrap_or_default();
    };

    if request.method() == tauri::http::Method::OPTIONS {
        return cors_builder(StatusCode::NO_CONTENT, allowed_origin)
            .body(Vec::new())
            .unwrap_or_default();
    }

    let Some(raw_file_path) = extract_file_path(request.uri()) else {
        return cors_builder(StatusCode::BAD_REQUEST, allowed_origin)
            .body(b"Invalid path".to_vec())
            .unwrap_or_default();
    };

    if let Ok(sym_meta) = std::fs::symlink_metadata(&raw_file_path) {
        if sym_meta.file_type().is_symlink() {
            return cors_builder(StatusCode::FORBIDDEN, allowed_origin)
                .body(b"Symlinks are not allowed".to_vec())
                .unwrap_or_default();
        }
    }

    let Some(file_path) = canonicalize_within_allowed_roots(&raw_file_path) else {
        return cors_builder(StatusCode::FORBIDDEN, allowed_origin)
            .body(b"Path outside allowed media directories".to_vec())
            .unwrap_or_default();
    };

    if !is_allowed_media_ext(&file_path) {
        return cors_builder(StatusCode::FORBIDDEN, allowed_origin)
            .body(b"Forbidden file type".to_vec())
            .unwrap_or_default();
    }

    let Ok(mut file) = File::open(&file_path) else {
        return cors_builder(StatusCode::NOT_FOUND, allowed_origin)
            .body(b"Not found".to_vec())
            .unwrap_or_default();
    };

    let Ok(meta) = file.metadata() else {
        return cors_builder(StatusCode::NOT_FOUND, allowed_origin)
            .body(b"Not found".to_vec())
            .unwrap_or_default();
    };

    if !meta.is_file() {
        return cors_builder(StatusCode::NOT_FOUND, allowed_origin)
            .body(b"Not a file".to_vec())
            .unwrap_or_default();
    }

    let total = meta.len();
    let content_type = mime_type_for(&file_path);
    let cache_control = cache_control_for_path(&file_path);

    if request.method() == tauri::http::Method::HEAD {
        return cors_builder_with_cache(StatusCode::OK, allowed_origin, cache_control)
            .header(header::CONTENT_TYPE, content_type)
            .header(header::CONTENT_LENGTH, total.to_string())
            .header(header::ACCEPT_RANGES, "bytes")
            .body(Vec::new())
            .unwrap_or_default();
    }

    if let Some(range_val) = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
    {
        let Some((start, end)) = parse_range(range_val, total) else {
            return cors_builder(StatusCode::RANGE_NOT_SATISFIABLE, allowed_origin)
                .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                .body(Vec::new())
                .unwrap_or_default();
        };

        let len = (end - start + 1) as usize;
        let mut buf = vec![0u8; len];
        if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
            return cors_builder(StatusCode::INTERNAL_SERVER_ERROR, allowed_origin)
                .body(Vec::new())
                .unwrap_or_default();
        }

        return cors_builder_with_cache(StatusCode::PARTIAL_CONTENT, allowed_origin, cache_control)
            .header(header::CONTENT_TYPE, content_type)
            .header(header::CONTENT_LENGTH, len.to_string())
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{total}"),
            )
            .header(header::ACCEPT_RANGES, "bytes")
            .body(buf)
            .unwrap_or_default();
    }

    if total > MAX_NON_RANGE_BYTES {
        let end = MAX_CHUNK_SIZE.min(total).saturating_sub(1);
        let len = (end + 1) as usize;
        let mut buf = vec![0u8; len];
        if file.read_exact(&mut buf).is_err() {
            return cors_builder(StatusCode::INTERNAL_SERVER_ERROR, allowed_origin)
                .body(Vec::new())
                .unwrap_or_default();
        }
        return cors_builder_with_cache(StatusCode::PARTIAL_CONTENT, allowed_origin, cache_control)
            .header(header::CONTENT_TYPE, content_type)
            .header(header::CONTENT_LENGTH, len.to_string())
            .header(header::CONTENT_RANGE, format!("bytes 0-{end}/{total}"))
            .header(header::ACCEPT_RANGES, "bytes")
            .body(buf)
            .unwrap_or_default();
    }

    let mut buf = Vec::with_capacity(total as usize);
    if file.read_to_end(&mut buf).is_err() {
        return cors_builder(StatusCode::INTERNAL_SERVER_ERROR, allowed_origin)
            .body(Vec::new())
            .unwrap_or_default();
    }

    cors_builder_with_cache(StatusCode::OK, allowed_origin, cache_control)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, total.to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .body(buf)
        .unwrap_or_default()
}

fn move_single_file(src: &Path, dst: &Path) -> Result<(), String> {
    if std::fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    std::fs::copy(src, dst).map_err(|e| format!("No se pudo copiar el archivo: {e}"))?;
    std::fs::remove_file(src).map_err(|e| format!("No se pudo eliminar el archivo original: {e}"))?;
    Ok(())
}

/// Moves a media file (and matching `.lrc` / thumbnail sidecars) into `dest_dir`, avoiding overwrites.
pub fn move_media_file_to_dir(src_file: &Path, dest_dir: &Path) -> Result<PathBuf, String> {
    let src_sym = std::fs::symlink_metadata(src_file)
        .map_err(|_| "El archivo no existe.".to_string())?;
    if src_sym.file_type().is_symlink() {
        return Err("No se permite mover enlaces simbólicos.".to_string());
    }
    let dest_sym = std::fs::symlink_metadata(dest_dir)
        .map_err(|_| "La carpeta de destino no existe.".to_string())?;
    if dest_sym.file_type().is_symlink() {
        return Err("La carpeta de destino no puede ser un enlace simbólico.".to_string());
    }

    let canonical_src = std::fs::canonicalize(src_file)
        .map_err(|_| "El archivo no existe.".to_string())?;
    let canonical_dest = std::fs::canonicalize(dest_dir)
        .map_err(|_| "La carpeta de destino no existe.".to_string())?;

    if !canonical_src.is_file() {
        return Err("El archivo no existe.".to_string());
    }
    if !canonical_dest.is_dir() {
        return Err("La carpeta de destino no existe.".to_string());
    }
    if !is_playable_media_ext(&canonical_src) {
        return Err("Tipo de archivo no permitido.".to_string());
    }
    if canonical_src.parent() == Some(canonical_dest.as_path()) {
        return Ok(src_file.to_path_buf());
    }
    let file_name = canonical_src
        .file_name()
        .ok_or_else(|| "Nombre de archivo inválido.".to_string())?;
    let stem = canonical_src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("media");
    let ext = canonical_src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");

    let mut dest_file = dest_dir.join(file_name);
    let mut counter = 1u32;
    while dest_file.exists() {
        let candidate = if ext.is_empty() {
            format!("{stem} ({counter})")
        } else {
            format!("{stem} ({counter}).{ext}")
        };
        dest_file = dest_dir.join(candidate);
        counter += 1;
    }

    move_single_file(src_file, &dest_file)?;

    for sidecar_ext in ["lrc", "jpg", "jpeg", "png", "webp"] {
        let sidecar_src = src_file.with_extension(sidecar_ext);
        let is_safe_sidecar = std::fs::symlink_metadata(&sidecar_src)
            .map(|m| m.is_file() && !m.file_type().is_symlink())
            .unwrap_or(false);
        if is_safe_sidecar {
            let sidecar_dst = dest_file.with_extension(sidecar_ext);
            let _ = move_single_file(&sidecar_src, &sidecar_dst);
        }
    }

    Ok(dest_file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playable_media_ext_accepts_video_and_audio_only() {
        assert!(is_playable_media_ext(Path::new("video.mp4")));
        assert!(is_playable_media_ext(Path::new("clip.MKV")));
        assert!(is_playable_media_ext(Path::new("track.mp3")));
        assert!(is_playable_media_ext(Path::new("audio.opus")));

        assert!(!is_playable_media_ext(Path::new("thumb.jpg")));
        assert!(!is_playable_media_ext(Path::new("app.exe")));
        assert!(!is_playable_media_ext(Path::new("script.bat")));
        assert!(!is_playable_media_ext(Path::new("notes.txt")));
    }

    #[test]
    fn safe_user_dir_rejects_traversal_unc_system_and_hidden_dirs() {
        assert!(!is_safe_user_dir(Path::new("\\\\evil-server\\share\\videos")));
        assert!(!is_safe_user_dir(Path::new("C:\\Users\\user\\..\\Windows")));
        assert!(!is_safe_user_dir(Path::new("C:\\Windows\\System32")));
        assert!(!is_safe_user_dir(Path::new("C:\\Users\\user\\.ssh")));
        assert!(!is_safe_user_dir(Path::new("C:\\Users\\user\\AppData\\Local")));
        assert!(is_safe_user_dir(Path::new("C:\\Users\\user\\Downloads")));
        assert!(is_safe_user_dir(Path::new("D:\\Media\\Playlists")));
    }

    #[test]
    fn move_media_file_to_dir_moves_media_and_lrc_and_avoids_overwrite() {
        let base = std::env::temp_dir().join(format!("downplay_move_test_{}", std::process::id()));
        let dir_a = base.join("a");
        let dir_b = base.join("b");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&dir_a).unwrap();
        std::fs::create_dir_all(&dir_b).unwrap();

        let src = dir_a.join("song.mp3");
        let src_lrc = dir_a.join("song.lrc");
        let existing = dir_b.join("song.mp3");
        std::fs::write(&src, b"audio").unwrap();
        std::fs::write(&src_lrc, b"[00:01.00] hi").unwrap();
        std::fs::write(&existing, b"old").unwrap();

        let moved = move_media_file_to_dir(&src, &dir_b).expect("move succeeds");
        assert_eq!(moved, dir_b.join("song (1).mp3"));
        assert!(moved.is_file());
        assert!(dir_b.join("song (1).lrc").is_file());
        assert!(!src.exists());
        assert!(!src_lrc.exists());
        assert!(existing.is_file());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn safe_user_dir_rejects_android_and_unix_system_dirs() {
        assert!(!is_safe_user_dir(Path::new("/data/user/0/com.downplay.mobile/files/cookies")));
        assert!(!is_safe_user_dir(Path::new("/data")));
        assert!(!is_safe_user_dir(Path::new("/system/bin")));
        assert!(!is_safe_user_dir(Path::new("/vendor/lib")));
        assert!(!is_safe_user_dir(Path::new("/apex/com.android.art")));
        assert!(!is_safe_user_dir(Path::new("/product/app")));
        assert!(!is_safe_user_dir(Path::new("/odm/etc")));
        assert!(!is_safe_user_dir(Path::new("/mnt/vendor/persist")));
        assert!(is_safe_user_dir(Path::new("/storage/emulated/0/Music/Down-Play")));
        assert!(is_safe_user_dir(Path::new("/sdcard/Movies/Down-Play")));
    }

    #[test]
    fn parse_range_handles_zero_total_and_u64_max_without_overflow() {
        assert_eq!(parse_range("bytes=-10", 0), None);
        assert_eq!(parse_range("bytes=0-10", 0), None);
        assert_eq!(parse_range("bytes=0-", 0), None);

        let max_start = format!("bytes={}-", u64::MAX);
        assert_eq!(parse_range(&max_start, 1024), None);
        assert_eq!(parse_range(&max_start, u64::MAX), None);

        let near_max = format!("bytes={}-", u64::MAX - 10);
        assert_eq!(parse_range(&near_max, u64::MAX), Some((u64::MAX - 10, u64::MAX - 1)));

        assert_eq!(parse_range("bytes=0-9", 100), Some((0, 9)));
        assert_eq!(parse_range("bytes=-10", 100), Some((90, 99)));
    }

    #[test]
    fn move_media_file_to_dir_rejects_non_media_and_symlinks() {
        let base = std::env::temp_dir().join(format!("downplay_move_sec_test_{}", std::process::id()));
        let dir_a = base.join("a");
        let dir_b = base.join("b");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&dir_a).unwrap();
        std::fs::create_dir_all(&dir_b).unwrap();

        let non_media = dir_a.join("secret.txt");
        std::fs::write(&non_media, b"secret").unwrap();
        assert!(move_media_file_to_dir(&non_media, &dir_b).is_err());

        let link_path = dir_a.join("fake.mp3");
        #[cfg(unix)]
        let link_created = std::os::unix::fs::symlink(&non_media, &link_path).is_ok();
        #[cfg(windows)]
        let link_created = std::os::windows::fs::symlink_file(&non_media, &link_path).is_ok();

        if link_created {
            assert!(move_media_file_to_dir(&link_path, &dir_b).is_err());
        }

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn canonicalize_deletable_subdir_protects_roots_and_internal_dirs() {
        let base = std::env::temp_dir().join(format!("downplay_del_root_test_{}", std::process::id()));
        let user_root = base.join("user_root");
        let child_dir = user_root.join("playlist_sub");
        let internal_root = base.join("internal_cache");
        let internal_sub = internal_root.join("sub");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&child_dir).unwrap();
        std::fs::create_dir_all(&internal_sub).unwrap();

        let reg_user = register_app_media_root(&user_root).expect("register user root");
        let _reg_internal = register_trusted_internal_root(&internal_root).expect("register internal root");

        // Deleting a root itself or anything under an internal root must fail.
        assert!(canonicalize_deletable_subdir(&reg_user).is_none());
        assert!(canonicalize_deletable_subdir(&internal_root).is_none());
        assert!(canonicalize_deletable_subdir(&internal_sub).is_none());

        // Deleting a strict subdirectory under a user root succeeds.
        assert!(canonicalize_deletable_subdir(&child_dir).is_some());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn cache_control_for_path_caches_hashed_thumbs_and_no_stores_mutable_media() {
        assert_eq!(
            cache_control_for_path(Path::new("/app/cache/thumbs/thumb_0123456789abcdef.jpg")),
            "private, max-age=86400, immutable"
        );
        assert_eq!(
            cache_control_for_path(Path::new("/app/cache/thumbs/thumb_a3_0123456789abcdef.jpg")),
            "private, max-age=86400, immutable"
        );
        assert_eq!(
            cache_control_for_path(Path::new("/storage/emulated/0/Music/song.mp3")),
            "no-store"
        );
        assert_eq!(
            cache_control_for_path(Path::new("/storage/emulated/0/Music/thumb_cover.jpg")),
            "no-store"
        );
        assert_eq!(
            cache_control_for_path(Path::new("/app/cache/thumbs/other.jpg")),
            "no-store"
        );
        assert_eq!(
            cache_control_for_path(Path::new("/app/cache/thumbs/thumb_clip.mp4")),
            "no-store"
        );

        let base = std::env::temp_dir().join(format!("downplay_cache_hdr_test_{}", std::process::id()));
        let thumbs_dir = base.join("thumbs");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&thumbs_dir).unwrap();
        let _ = register_trusted_internal_root(&thumbs_dir).unwrap();
        let thumb_file = thumbs_dir.join("thumb_deadbeef.jpg");
        std::fs::write(&thumb_file, b"\xFF\xD8\xFF\xD9").unwrap();

        let url = to_local_media_url(&thumb_file);
        let req = Request::builder()
            .method("GET")
            .uri(url)
            .body(Vec::new())
            .unwrap();
        let resp = handle_request_sync(req);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers()
                .get(header::CACHE_CONTROL)
                .and_then(|v| v.to_str().ok()),
            Some("private, max-age=86400, immutable")
        );

        let _ = std::fs::remove_dir_all(&base);
    }
}
