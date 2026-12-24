use futures_util::StreamExt;
use ring::digest::{Context, SHA256};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use tokio::io::AsyncWriteExt;

use crate::http::{validate_allowed_media_url, HttpState};

const MAX_CACHED_MEDIA_BYTES: u64 = 16 * 1024 * 1024;
const DEFAULT_MEDIA_CACHE_LIMIT_MB: u64 = 250;
const MIN_MEDIA_CACHE_LIMIT_MB: u64 = 50;
const MAX_MEDIA_CACHE_LIMIT_MB: u64 = 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MediaCacheConfig {
    limit_mb: u64,
}

impl Default for MediaCacheConfig {
    fn default() -> Self {
        Self {
            limit_mb: DEFAULT_MEDIA_CACHE_LIMIT_MB,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaCacheStats {
    pub file_count: usize,
    pub total_bytes: u64,
    pub limit_mb: u64,
}

pub struct MediaCacheState {
    limit_mb: Mutex<Option<u64>>,
}

impl Default for MediaCacheState {
    fn default() -> Self {
        Self {
            limit_mb: Mutex::new(None),
        }
    }
}

pub fn media_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Không thể xác định thư mục cache: {e}"))?;
    let dir = base.join("media_cache");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không thể tạo thư mục media cache: {e}"))?;
    Ok(dir)
}

fn config_path(dir: &Path) -> PathBuf {
    dir.join("config.json")
}

fn clamp_limit_mb(limit_mb: u64) -> u64 {
    limit_mb.clamp(MIN_MEDIA_CACHE_LIMIT_MB, MAX_MEDIA_CACHE_LIMIT_MB)
}

fn load_limit_mb(dir: &Path, state: &MediaCacheState) -> u64 {
    if let Ok(guard) = state.limit_mb.lock() {
        if let Some(val) = *guard {
            return val;
        }
    }
    let loaded = std::fs::read_to_string(config_path(dir))
        .ok()
        .and_then(|s| serde_json::from_str::<MediaCacheConfig>(&s).ok())
        .map(|c| clamp_limit_mb(c.limit_mb))
        .unwrap_or(DEFAULT_MEDIA_CACHE_LIMIT_MB);
    if let Ok(mut guard) = state.limit_mb.lock() {
        *guard = Some(loaded);
    }
    loaded
}

fn save_limit_mb(dir: &Path, state: &MediaCacheState, limit_mb: u64) -> Result<u64, String> {
    let clamped = clamp_limit_mb(limit_mb);
    let cfg = MediaCacheConfig { limit_mb: clamped };
    let serialized = serde_json::to_string_pretty(&cfg)
        .map_err(|e| format!("Lỗi lưu cấu hình cache: {e}"))?;
    std::fs::write(config_path(dir), serialized)
        .map_err(|e| format!("Không thể ghi cấu hình cache: {e}"))?;
    if let Ok(mut guard) = state.limit_mb.lock() {
        *guard = Some(clamped);
    }
    Ok(clamped)
}

pub fn hash_media_url(url: &str) -> String {
    let mut ctx = Context::new(&SHA256);
    ctx.update(url.trim().as_bytes());
    let digest = ctx.finish();
    let mut out = String::with_capacity(64);
    for b in digest.as_ref() {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn is_valid_cache_key(key: &str) -> bool {
    key.len() == 64 && key.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("image/png");
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if brand == b"avif" || brand == b"avis" {
            return Some("image/avif");
        }
        if brand == b"heic" || brand == b"heix" || brand == b"mif1" {
            return Some("image/heic");
        }
    }
    None
}

pub fn detect_media_mime(bytes: &[u8]) -> Option<&'static str> {
    if let Some(img) = detect_image_mime(bytes) {
        return Some(img);
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if matches!(
            brand,
            b"isom"
                | b"iso2"
                | b"mp41"
                | b"mp42"
                | b"avc1"
                | b"hvc1"
                | b"hev1"
                | b"MSNV"
                | b"M4V "
                | b"qt  "
                | b"dash"
        ) {
            return Some("video/mp4");
        }
    }
    if bytes.len() >= 4 && &bytes[0..4] == b"\x1A\x45\xDF\xA3" {
        return Some("video/webm");
    }
    None
}

/// Parses a single HTTP `Range: bytes=start-end` header against `total_len`.
/// Returns `Ok(Some((start, end_inclusive)))` for a valid range, `Ok(None)` if no `bytes=` prefix,
/// or `Err(())` when the range is unsatisfiable (`416`).
pub fn parse_http_byte_range(range_header: &str, total_len: usize) -> Result<Option<(usize, usize)>, ()> {
    let trimmed = range_header.trim();
    let Some(spec) = trimmed.strip_prefix("bytes=") else {
        return Ok(None);
    };
    if total_len == 0 {
        return Err(());
    }
    let first_range = spec.split(',').next().unwrap_or("").trim();
    let Some((start_s, end_s)) = first_range.split_once('-') else {
        return Ok(None);
    };
    let start_s = start_s.trim();
    let end_s = end_s.trim();

    if start_s.is_empty() {
        // Suffix byte range: `bytes=-500`
        let suffix_len = end_s.parse::<usize>().map_err(|_| ())?;
        if suffix_len == 0 {
            return Err(());
        }
        let start = total_len.saturating_sub(suffix_len);
        return Ok(Some((start, total_len - 1)));
    }

    let start = start_s.parse::<usize>().map_err(|_| ())?;
    if start >= total_len {
        return Err(());
    }
    let end = if end_s.is_empty() {
        total_len - 1
    } else {
        let parsed_end = end_s.parse::<usize>().map_err(|_| ())?;
        if parsed_end < start {
            return Err(());
        }
        parsed_end.min(total_len - 1)
    };
    Ok(Some((start, end)))
}

fn cache_file_path(dir: &Path, key: &str) -> Option<PathBuf> {
    if !is_valid_cache_key(key) {
        return None;
    }
    Some(dir.join(format!("{key}.bin")))
}

fn scan_cache_entries(dir: &Path) -> Vec<(PathBuf, u64, SystemTime)> {
    let mut entries = Vec::new();
    let Ok(rd) = std::fs::read_dir(dir) else {
        return entries;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("bin") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                let mtime = meta.modified().unwrap_or(UNIX_EPOCH);
                entries.push((path, meta.len(), mtime));
            }
        }
    }
    entries
}

pub fn prune_cache_dir_to_budget(dir: &Path, max_bytes: u64) -> (usize, u64) {
    let mut entries = scan_cache_entries(dir);
    let mut total: u64 = entries.iter().map(|(_, len, _)| *len).sum();
    if total <= max_bytes {
        return (entries.len(), total);
    }

    // Oldest modified first (LRU eviction)
    entries.sort_by_key(|(_, _, mtime)| *mtime);

    let mut remaining = entries.len();
    for (path, len, _) in entries {
        if total <= max_bytes {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
            remaining = remaining.saturating_sub(1);
        }
    }
    (remaining, total)
}

/// Serves a cached binary image from `app_cache_dir/media_cache/<sha256>.bin` for the
/// `kfmedia` custom URI scheme protocol. Never allows path traversal or non-image bytes.
pub fn handle_kfmedia_protocol(
    app: &AppHandle,
    request: tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    let raw_path = request.uri().path().trim_matches('/');
    // Accept both `/<sha256>` and `/<sha256>.bin`
    let key = raw_path.strip_suffix(".bin").unwrap_or(raw_path);

    let not_found = || {
        tauri::http::Response::builder()
            .status(404)
            .header("Content-Type", "text/plain")
            .body(Vec::new())
            .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
    };

    if !is_valid_cache_key(key) {
        return not_found();
    }

    let Ok(dir) = media_cache_dir(app) else {
        return not_found();
    };
    let Some(path) = cache_file_path(&dir, key) else {
        return not_found();
    };

    let Ok(bytes) = std::fs::read(&path) else {
        return not_found();
    };
    let Some(mime) = detect_media_mime(&bytes) else {
        return not_found();
    };

    let total_len = bytes.len();
    let range_hdr = request
        .headers()
        .get("range")
        .or_else(|| request.headers().get("Range"))
        .and_then(|v| v.to_str().ok());

    if let Some(raw_range) = range_hdr {
        match parse_http_byte_range(raw_range, total_len) {
            Ok(Some((start, end))) => {
                let slice = bytes[start..=end].to_vec();
                let content_range = format!("bytes {start}-{end}/{total_len}");
                return tauri::http::Response::builder()
                    .status(206)
                    .header("Content-Type", mime)
                    .header("Accept-Ranges", "bytes")
                    .header("Content-Range", content_range)
                    .header("Content-Length", slice.len().to_string())
                    .header("Cache-Control", "public, max-age=31536000, immutable")
                    .header("X-Content-Type-Options", "nosniff")
                    .body(slice)
                    .unwrap_or_else(|_| not_found());
            }
            Err(()) => {
                return tauri::http::Response::builder()
                    .status(416)
                    .header("Content-Range", format!("bytes */{total_len}"))
                    .body(Vec::new())
                    .unwrap_or_else(|_| not_found());
            }
            Ok(None) => {}
        }
    }

    tauri::http::Response::builder()
        .status(200)
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", total_len.to_string())
        .header("Cache-Control", "public, max-age=31536000, immutable")
        .header("X-Content-Type-Options", "nosniff")
        .body(bytes)
        .unwrap_or_else(|_| not_found())
}

#[tauri::command]
pub async fn lookup_cached_media_keys(
    app: AppHandle,
    urls: Vec<String>,
) -> Result<Vec<Option<String>>, String> {
    if urls.len() > 200 {
        return Err("Quá nhiều URL trong một lần tra cứu cache.".into());
    }
    let dir = media_cache_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        urls.into_iter()
            .map(|url| {
                let key = hash_media_url(&url);
                let path = dir.join(format!("{key}.bin"));
                if path.is_file() {
                    Some(key)
                } else {
                    None
                }
            })
            .collect()
    })
    .await
    .map_err(|e| format!("Lỗi tra cứu media cache: {e}"))
}

#[tauri::command]
pub async fn cache_remote_media(
    app: AppHandle,
    http: State<'_, HttpState>,
    cache_state: State<'_, MediaCacheState>,
    url: String,
) -> Result<String, String> {
    let validated = validate_allowed_media_url(&url)?;
    let key = hash_media_url(validated.as_str());
    let dir = media_cache_dir(&app)?;
    let Some(dest_path) = cache_file_path(&dir, &key) else {
        return Err("Khóa cache không hợp lệ.".into());
    };

    if dest_path.is_file() {
        return Ok(key);
    }

    let resp = http
        .media_client
        .get(validated)
        .timeout(Duration::from_secs(25))
        .send()
        .await
        .map_err(|e| format!("Tải media vào cache thất bại: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {} khi tải media vào cache", resp.status()));
    }

    if let Some(len) = resp.content_length() {
        if len > MAX_CACHED_MEDIA_BYTES {
            return Err("Media vượt quá giới hạn cache 16 MB.".into());
        }
    }

    let mut buffer = Vec::with_capacity(
        resp.content_length()
            .unwrap_or(65_536)
            .min(MAX_CACHED_MEDIA_BYTES) as usize,
    );
    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Đọc dữ liệu media thất bại: {e}"))?;
        if (buffer.len() as u64).saturating_add(chunk.len() as u64) > MAX_CACHED_MEDIA_BYTES {
            return Err("Media vượt quá giới hạn cache 16 MB.".into());
        }
        buffer.extend_from_slice(&chunk);
    }

    if detect_media_mime(&buffer).is_none() {
        return Err("Dữ liệu tải về không phải định dạng ảnh/video hợp lệ.".into());
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = dir.join(format!("{key}.{}.{stamp}.tmp", std::process::id()));
    let mut file = tokio::fs::File::create(&tmp_path)
        .await
        .map_err(|e| format!("Không thể tạo file cache tạm: {e}"))?;
    if let Err(e) = file.write_all(&buffer).await {
        drop(file);
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(format!("Không thể ghi file cache: {e}"));
    }
    let _ = file.flush().await;
    drop(file);

    if let Err(e) = tokio::fs::rename(&tmp_path, &dest_path).await {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        // Another concurrent request may have written the exact same content-addressed file.
        if !dest_path.is_file() {
            return Err(format!("Không thể lưu file cache: {e}"));
        }
    }

    let limit_mb = load_limit_mb(&dir, &cache_state);
    let max_bytes = limit_mb.saturating_mul(1024 * 1024);
    let dir_clone = dir.clone();
    let _ = tokio::task::spawn_blocking(move || {
        prune_cache_dir_to_budget(&dir_clone, max_bytes);
    })
    .await;

    Ok(key)
}

#[tauri::command]
pub async fn get_media_cache_stats(
    app: AppHandle,
    cache_state: State<'_, MediaCacheState>,
) -> Result<MediaCacheStats, String> {
    let dir = media_cache_dir(&app)?;
    let limit_mb = load_limit_mb(&dir, &cache_state);
    let (file_count, total_bytes) = tokio::task::spawn_blocking(move || {
        let entries = scan_cache_entries(&dir);
        let total: u64 = entries.iter().map(|(_, len, _)| *len).sum();
        (entries.len(), total)
    })
    .await
    .map_err(|e| format!("Lỗi đọc thống kê media cache: {e}"))?;

    Ok(MediaCacheStats {
        file_count,
        total_bytes,
        limit_mb,
    })
}

#[tauri::command]
pub async fn set_media_cache_limit_mb(
    app: AppHandle,
    cache_state: State<'_, MediaCacheState>,
    limit_mb: u64,
) -> Result<MediaCacheStats, String> {
    let dir = media_cache_dir(&app)?;
    let clamped = save_limit_mb(&dir, &cache_state, limit_mb)?;
    let max_bytes = clamped.saturating_mul(1024 * 1024);
    let (file_count, total_bytes) =
        tokio::task::spawn_blocking(move || prune_cache_dir_to_budget(&dir, max_bytes))
            .await
            .map_err(|e| format!("Lỗi thu gọn media cache: {e}"))?;

    Ok(MediaCacheStats {
        file_count,
        total_bytes,
        limit_mb: clamped,
    })
}

#[tauri::command]
pub async fn clear_media_cache(app: AppHandle) -> Result<(), String> {
    let dir = media_cache_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        for (path, _, _) in scan_cache_entries(&dir) {
            let _ = std::fs::remove_file(path);
        }
    })
    .await
    .map_err(|e| format!("Lỗi xóa media cache: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_key_is_valid_64_hex_and_rejects_traversal() {
        let key = hash_media_url("https://firebasestorage.googleapis.com/v0/b/test/o/a.webp");
        assert!(is_valid_cache_key(&key));
        assert!(!is_valid_cache_key("../etc/passwd"));
        assert!(!is_valid_cache_key(&key.to_uppercase()));
        assert!(!is_valid_cache_key("short"));
    }

    #[test]
    fn detects_supported_image_magic_bytes() {
        assert_eq!(detect_image_mime(b"RIFF\x24\x00\x00\x00WEBPVP8 "), Some("image/webp"));
        assert_eq!(detect_image_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(
            detect_image_mime(b"\x89PNG\r\n\x1a\n\x00\x00"),
            Some("image/png")
        );
        assert_eq!(detect_image_mime(b"GIF89a\x01\x00"), Some("image/gif"));
        assert_eq!(detect_image_mime(b"<html>not-an-image</html>"), None);
        assert_eq!(
            detect_media_mime(b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00"),
            Some("video/mp4")
        );
        assert_eq!(
            detect_media_mime(b"\x1A\x45\xDF\xA3\x93\x42\x82\x88webm"),
            Some("video/webm")
        );
    }

    #[test]
    fn parses_http_byte_ranges_for_cached_video_streaming() {
        assert_eq!(parse_http_byte_range("bytes=0-1023", 5000), Ok(Some((0, 1023))));
        assert_eq!(parse_http_byte_range("bytes=1000-", 5000), Ok(Some((1000, 4999))));
        assert_eq!(parse_http_byte_range("bytes=-500", 5000), Ok(Some((4500, 4999))));
        assert_eq!(parse_http_byte_range("bytes=0-99999", 5000), Ok(Some((0, 4999))));
        assert!(parse_http_byte_range("bytes=6000-7000", 5000).is_err());
        assert!(parse_http_byte_range("bytes=500-100", 5000).is_err());
    }

    #[test]
    fn prunes_oldest_entries_when_exceeding_budget() {
        let tmp = std::env::temp_dir().join(format!(
            "keepframe_media_cache_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).expect("create temp cache dir");

        let k1 = hash_media_url("https://firebasestorage.googleapis.com/1");
        let k2 = hash_media_url("https://firebasestorage.googleapis.com/2");
        let k3 = hash_media_url("https://firebasestorage.googleapis.com/3");

        let p1 = tmp.join(format!("{k1}.bin"));
        let p2 = tmp.join(format!("{k2}.bin"));
        let p3 = tmp.join(format!("{k3}.bin"));

        std::fs::write(&p1, vec![1u8; 40]).expect("write 1");
        std::thread::sleep(Duration::from_millis(25));
        std::fs::write(&p2, vec![2u8; 40]).expect("write 2");
        std::thread::sleep(Duration::from_millis(25));
        std::fs::write(&p3, vec![3u8; 40]).expect("write 3");

        let (count, total) = prune_cache_dir_to_budget(&tmp, 85);
        assert_eq!(count, 2);
        assert_eq!(total, 80);
        assert!(!p1.exists(), "oldest entry must be evicted first");
        assert!(p2.exists());
        assert!(p3.exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
