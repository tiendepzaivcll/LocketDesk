use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::http::{validate_allowed_media_url, HttpState};
use crate::media_cache::{detect_media_mime, hash_media_url, media_cache_dir};

const TARGET_VIDEO_BYTES: f64 = 5_600_000.0;
const HARD_LOCKET_VIDEO_LIMIT_BYTES: usize = 5_980_000;
const RETRY_OVERSHOOT_THRESHOLD_BYTES: usize = 5_920_000;
const MAX_INPUT_IMAGE_BYTES: usize = 32 * 1024 * 1024;
const MAX_INPUT_VIDEO_BYTES: u64 = 512 * 1024 * 1024;
const MAX_INLINE_VIDEO_BUFFER_BYTES: usize = 160 * 1024 * 1024;
const MAX_REMOTE_MEDIA_BYTES: u64 = 64 * 1024 * 1024;
const MAX_BULK_EXPORT_ITEMS: usize = 1500;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressProgressPayload {
    pub percent: u8,
    pub label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressedVideoResult {
    pub video_base64: String,
    pub thumbnail_base64: String,
    pub size_bytes: usize,
    pub duration_sec: f64,
    pub codec: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkExportMomentEntry {
    pub moment_uid: String,
    pub url: String,
    pub suggested_filename: String,
    pub author_name: Option<String>,
    pub caption: Option<String>,
    pub created_at_iso: Option<String>,
    pub is_video: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkExportProgressPayload {
    pub completed: usize,
    pub total: usize,
    pub percent: u8,
    pub current_label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkExportResult {
    pub saved: bool,
    pub exported_count: usize,
    pub skipped_count: usize,
    pub total_bytes: u64,
    pub archive_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NowPlayingMedia {
    pub title: String,
    pub artist: String,
    pub source_app: Option<String>,
}

fn configure_hidden_command(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    #[cfg(not(target_os = "windows"))]
    let _ = cmd;
}

fn resolve_ffmpeg_bin() -> String {
    for env_name in ["LOCKETDESK_FFMPEG_PATH", "KEEPFRAME_FFMPEG_PATH"] {
        if let Ok(custom) = std::env::var(env_name) {
            let trimmed = custom.trim();
            if !trimmed.is_empty() && Path::new(trimmed).exists() {
                return trimmed.to_string();
            }
        }
    }

    #[cfg(target_os = "windows")]
    let candidates: &[&str] = &[r"C:\ffmpeg\bin\ffmpeg.exe"];

    #[cfg(target_os = "linux")]
    let candidates: &[&str] = &["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/snap/bin/ffmpeg"];

    #[cfg(target_os = "macos")]
    let candidates: &[&str] = &[
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ];

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    let candidates: &[&str] = &[];

    for candidate in candidates {
        if Path::new(candidate).exists() {
            return (*candidate).to_string();
        }
    }

    "ffmpeg".to_string()
}

fn format_ffmpeg_missing_error(ffmpeg_bin: &str, err: &std::io::Error) -> String {
    #[cfg(target_os = "linux")]
    {
        format!(
            "Không thể chạy FFmpeg ({ffmpeg_bin}): {err}. Trên Ubuntu/Debian, hãy cài đặt bằng lệnh: sudo apt install ffmpeg"
        )
    }
    #[cfg(target_os = "macos")]
    {
        format!(
            "Không thể chạy FFmpeg ({ffmpeg_bin}): {err}. Trên macOS, hãy cài đặt bằng lệnh: brew install ffmpeg"
        )
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        format!(
            "Không thể chạy FFmpeg ({ffmpeg_bin}): {err}. Hãy cài FFmpeg vào PATH hoặc đặt tại C:\\ffmpeg\\bin\\ffmpeg.exe."
        )
    }
}

/// Sanitizes a suggested filename before passing it to the OS Save Dialog or ZIP writer so no path
/// separators (POSIX `/` or Windows `\`), traversal sequences, or control characters can
/// influence the target path on any OS.
fn sanitize_suggested_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("locket_media.webp");
    let cleaned: String = base
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() {
        "locket_media.webp".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn deduplicate_zip_entry_name(base_name: &str, used: &mut HashSet<String>) -> String {
    let safe = sanitize_suggested_filename(base_name);
    if used.insert(safe.to_ascii_lowercase()) {
        return safe;
    }
    let (stem, ext) = match safe.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() && !e.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (safe.clone(), String::new()),
    };
    for idx in 2..=9999 {
        let candidate = format!("{stem}_{idx}{ext}");
        if used.insert(candidate.to_ascii_lowercase()) {
            return candidate;
        }
    }
    format!("{stem}_dup{ext}")
}

fn validate_video_input_path(path: &Path) -> Result<PathBuf, String> {
    let canonical =
        std::fs::canonicalize(path).map_err(|e| format!("Không tìm thấy file video hợp lệ: {e}"))?;
    let meta = std::fs::metadata(&canonical)
        .map_err(|e| format!("Không thể kiểm tra file video: {e}"))?;
    if !meta.is_file() {
        return Err("Đường dẫn đã chọn không phải tệp video hợp lệ.".to_string());
    }
    if meta.len() == 0 {
        return Err("File video rỗng.".to_string());
    }
    if meta.len() > MAX_INPUT_VIDEO_BYTES {
        return Err("File video vượt quá giới hạn tối đa 512 MB.".to_string());
    }
    Ok(canonical)
}

/// Decodes PNG/JPEG bytes and encodes them as real lossy WebP via libwebp.
/// Used automatically on WebKit (WebKitGTK on Ubuntu & WKWebView on macOS), where
/// `canvas.toBlob("image/webp")` silently falls back to uncompressed PNG.
fn transcode_image_bytes_to_webp(input_bytes: &[u8], quality: f32) -> Result<Vec<u8>, String> {
    if input_bytes.is_empty() {
        return Err("Dữ liệu ảnh đầu vào rỗng.".to_string());
    }
    if input_bytes.len() > MAX_INPUT_IMAGE_BYTES {
        return Err("Ảnh đầu vào vượt quá giới hạn 32 MB.".to_string());
    }

    let img = image::load_from_memory(input_bytes)
        .map_err(|e| format!("Không thể giải mã ảnh đầu vào: {e}"))?;
    let rgba = img.to_rgba8();
    let (width, height) = rgba.dimensions();
    if width == 0 || height == 0 {
        return Err("Kích thước ảnh không hợp lệ.".to_string());
    }

    let clamped_quality = if quality.is_finite() {
        quality.clamp(10.0, 100.0)
    } else {
        88.0
    };
    let encoder = webp::Encoder::from_rgba(rgba.as_raw(), width, height);
    let encoded = encoder.encode(clamped_quality);
    if encoded.is_empty() {
        return Err("Bộ mã hóa WebP trả về dữ liệu rỗng.".to_string());
    }
    Ok(encoded.to_vec())
}

#[tauri::command]
pub async fn encode_image_to_webp(
    image_base64: String,
    quality: Option<f32>,
) -> Result<String, String> {
    let q = quality.unwrap_or(88.0);
    tokio::task::spawn_blocking(move || {
        let raw = BASE64
            .decode(image_base64.trim())
            .map_err(|e| format!("Không thể giải mã base64 ảnh: {e}"))?;
        let webp_bytes = transcode_image_bytes_to_webp(&raw, q)?;
        Ok(BASE64.encode(&webp_bytes))
    })
    .await
    .map_err(|e| format!("Lỗi luồng nén ảnh WebP: {e}"))?
}

fn parse_duration_seconds(stderr: &str) -> f64 {
    if let Some(pos) = stderr.find("Duration:") {
        let rest = &stderr[pos + 9..];
        let trimmed = rest.trim_start();
        let token = trimmed.split(',').next().unwrap_or("").trim();
        let parts: Vec<&str> = token.split(':').collect();
        if parts.len() == 3 {
            let h = parts[0].parse::<f64>().unwrap_or(0.0);
            let m = parts[1].parse::<f64>().unwrap_or(0.0);
            let s = parts[2].parse::<f64>().unwrap_or(0.0);
            return (h * 3600.0 + m * 60.0 + s).max(1.0);
        }
    }
    10.0
}

fn parse_progress_seconds(line: &str) -> Option<f64> {
    let idx = line.find("time=")?;
    let rest = &line[idx + 5..];
    let token = rest.split_whitespace().next()?;
    let parts: Vec<&str> = token.split(':').collect();
    if parts.len() == 3 {
        let h = parts[0].parse::<f64>().ok()?;
        let m = parts[1].parse::<f64>().ok()?;
        let s = parts[2].parse::<f64>().ok()?;
        return Some(h * 3600.0 + m * 60.0 + s);
    }
    None
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegStatus {
    pub available: bool,
    pub path: String,
    pub supports_hevc: bool,
}

async fn has_hevc_encoder(ffmpeg_bin: &str) -> bool {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.arg("-encoders")
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    configure_hidden_command(&mut cmd);
    match cmd.output().await {
        Ok(o) => String::from_utf8_lossy(&o.stdout).contains("libx265"),
        Err(_) => false,
    }
}

/// Checks whether FFmpeg is installed and reachable on this machine so Studio can adapt cleanly.
#[tauri::command]
pub async fn check_ffmpeg_status() -> FfmpegStatus {
    let bin = resolve_ffmpeg_bin();
    let mut cmd = Command::new(&bin);
    cmd.arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    configure_hidden_command(&mut cmd);

    let available = matches!(cmd.status().await, Ok(st) if st.success());
    let supports_hevc = if available {
        has_hevc_encoder(&bin).await
    } else {
        false
    };
    FfmpegStatus {
        available,
        path: bin,
        supports_hevc,
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_ffmpeg_square_encode_pass(
    app: &AppHandle,
    ffmpeg: &str,
    input_path: &str,
    out_video: &Path,
    use_hevc: bool,
    codec_name: &str,
    preset: &str,
    video_kbps: u32,
    audio_kbps: u32,
    has_audio: bool,
    fps_target: Option<u32>,
    gop: u32,
    max_square_dim: u32,
    start_sec: f64,
    clip_duration: Option<f64>,
    expected_duration: f64,
    pass_label_prefix: &str,
) -> Result<(), String> {
    let vf = format!(
        "crop='min(iw,ih)':'min(iw,ih)',scale='min({max_square_dim},trunc(iw/2)*2)':'min({max_square_dim},trunc(ih/2)*2)'"
    );
    let mut args: Vec<String> = vec!["-y".into()];
    if start_sec > 0.05 {
        args.extend(["-ss".into(), format!("{start_sec:.2}")]);
    }
    args.extend(["-i".into(), input_path.to_string()]);
    if let Some(dur) = clip_duration {
        if dur > 0.2 {
            args.extend(["-t".into(), format!("{dur:.2}")]);
        }
    }

    if use_hevc {
        args.extend([
            "-c:v".into(),
            "libx265".into(),
            "-tag:v".into(),
            "hvc1".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-preset".into(),
            preset.into(),
            "-b:v".into(),
            format!("{video_kbps}k"),
            "-maxrate".into(),
            format!("{video_kbps}k"),
            "-bufsize".into(),
            format!("{}k", (video_kbps as f64 * 1.2) as u32),
            "-g".into(),
            gop.to_string(),
            "-keyint_min".into(),
            (gop / 2).to_string(),
            "-x265-params".into(),
            "no-open-gop=1:repeat-headers=1".into(),
            "-vf".into(),
            vf,
            "-movflags".into(),
            "+faststart".into(),
        ]);
    } else {
        args.extend([
            "-c:v".into(),
            "libx264".into(),
            "-profile:v".into(),
            "high".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-preset".into(),
            preset.into(),
            "-b:v".into(),
            format!("{video_kbps}k"),
            "-maxrate".into(),
            format!("{video_kbps}k"),
            "-bufsize".into(),
            format!("{}k", (video_kbps as f64 * 1.6) as u32),
            "-g".into(),
            gop.to_string(),
            "-keyint_min".into(),
            (gop / 2).to_string(),
            "-vf".into(),
            vf,
            "-movflags".into(),
            "+faststart".into(),
        ]);
    }

    if let Some(fps) = fps_target {
        args.extend(["-r".into(), fps.to_string()]);
    }

    if has_audio && audio_kbps > 0 {
        args.extend([
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            format!("{audio_kbps}k"),
        ]);
    } else {
        args.push("-an".into());
    }

    args.push(out_video.to_string_lossy().to_string());

    let mut cmd = Command::new(ffmpeg);
    cmd.args(&args).stdout(Stdio::null()).stderr(Stdio::piped());
    configure_hidden_command(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format_ffmpeg_missing_error(ffmpeg, &e))?;

    if let Some(stderr) = child.stderr.take() {
        let mut reader = BufReader::new(stderr).lines();
        let mut last_pct: u8 = 0;
        while let Ok(Some(line)) = reader.next_line().await {
            if let Some(sec) = parse_progress_seconds(&line) {
                let pct = ((sec / expected_duration.max(1.0)) * 100.0).clamp(1.0, 99.0) as u8;
                if pct != last_pct {
                    last_pct = pct;
                    let _ = app.emit(
                        "media:compress-progress",
                        CompressProgressPayload {
                            percent: pct,
                            label: format!("{pass_label_prefix} {codec_name} ({pct}%)..."),
                        },
                    );
                }
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Lỗi chờ FFmpeg: {e}"))?;
    if !status.success() {
        let _ = tokio::fs::remove_file(out_video).await;
        return Err("FFmpeg xử lý video thất bại.".into());
    }
    Ok(())
}

async fn compress_video_file_internal(
    app: &AppHandle,
    canonical_input: &Path,
    priority: Option<String>,
    trim_start_sec: Option<f64>,
    trim_duration_sec: Option<f64>,
) -> Result<CompressedVideoResult, String> {
    let input_path = canonical_input.to_string_lossy().to_string();
    let ffmpeg = resolve_ffmpeg_bin();

    let _ = app.emit(
        "media:compress-progress",
        CompressProgressPayload {
            percent: 2,
            label: "Đang phân tích video...".into(),
        },
    );

    let mut probe_cmd = Command::new(&ffmpeg);
    probe_cmd
        .args(["-i", &input_path])
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    configure_hidden_command(&mut probe_cmd);

    let probe = probe_cmd
        .output()
        .await
        .map_err(|e| format_ffmpeg_missing_error(&ffmpeg, &e))?;

    let probe_err = String::from_utf8_lossy(&probe.stderr);
    let raw_duration = parse_duration_seconds(&probe_err);
    let has_audio = probe_err.contains("Audio:");

    let start_sec = trim_start_sec
        .unwrap_or(0.0)
        .max(0.0)
        .min((raw_duration - 0.5).max(0.0));
    let remaining = (raw_duration - start_sec).max(1.0);
    let clip_duration = trim_duration_sec
        .filter(|&d| d.is_finite() && d > 0.4)
        .map(|d| d.min(remaining));
    let duration = clip_duration.unwrap_or(remaining).max(1.0);

    let total_kbps = (TARGET_VIDEO_BYTES * 8.0 / duration) / 1000.0;
    let norm_p = priority.unwrap_or_else(|| "balanced".into()).to_lowercase();

    let audio_kbps: u32 = if !has_audio {
        0
    } else if norm_p == "audio" || norm_p == "music" {
        if duration > 300.0 {
            64
        } else if duration > 120.0 {
            96
        } else if duration > 45.0 {
            128
        } else {
            160
        }
    } else if norm_p == "video" || norm_p == "resolution" {
        if duration > 300.0 {
            24
        } else if duration > 120.0 {
            32
        } else if duration > 45.0 {
            48
        } else {
            64
        }
    } else if duration > 300.0 {
        32
    } else if duration > 120.0 {
        64
    } else if duration > 45.0 {
        96
    } else {
        128
    };

    let (fps_target, mux_overhead): (Option<u32>, f64) = if duration > 300.0 {
        (Some(24), 0.88)
    } else if duration > 120.0 {
        (Some(30), 0.91)
    } else {
        (None, 0.94)
    };

    let gop = fps_target.unwrap_or(30) * 2;
    let net_kbps = total_kbps * mux_overhead;
    let video_kbps = ((net_kbps as i64) - (audio_kbps as i64)).clamp(35, 4200) as u32;
    let max_square_dim: u32 = if video_kbps < 420 { 720 } else { 1080 };

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_dir = std::env::temp_dir();
    let out_video = tmp_dir.join(format!("locketdesk_out_{}_{stamp}.mp4", std::process::id()));
    let out_thumb = tmp_dir.join(format!("locketdesk_thumb_{}_{stamp}.webp", std::process::id()));
    let out_thumb_png = tmp_dir.join(format!("locketdesk_thumb_{}_{stamp}.png", std::process::id()));

    let use_hevc = has_hevc_encoder(&ffmpeg).await;
    let codec_name = if use_hevc { "hevc" } else { "h264" };
    let preset = if duration > 180.0 { "veryfast" } else { "fast" };

    run_ffmpeg_square_encode_pass(
        app,
        &ffmpeg,
        &input_path,
        &out_video,
        use_hevc,
        codec_name,
        preset,
        video_kbps,
        audio_kbps,
        has_audio,
        fps_target,
        gop,
        max_square_dim,
        start_sec,
        clip_duration,
        duration,
        "Đang cắt vuông 1:1 & nén video",
    )
    .await?;

    // Overshoot safety guard: if high-motion video exceeded 5.92 MB, run a tighter 720p pass
    let first_len = tokio::fs::metadata(&out_video)
        .await
        .map(|m| m.len() as usize)
        .unwrap_or(0);
    if first_len > RETRY_OVERSHOOT_THRESHOLD_BYTES {
        let ratio = (5_450_000.0 / (first_len as f64)).clamp(0.45, 0.78);
        let tighter_video_kbps = ((video_kbps as f64 * ratio) as u32).max(32);
        let tighter_audio_kbps = if audio_kbps > 64 { 64 } else { audio_kbps };
        run_ffmpeg_square_encode_pass(
            app,
            &ffmpeg,
            &input_path,
            &out_video,
            use_hevc,
            codec_name,
            "fast",
            tighter_video_kbps,
            tighter_audio_kbps,
            has_audio,
            Some(fps_target.unwrap_or(24)),
            gop,
            720,
            start_sec,
            clip_duration,
            duration,
            "Đang tinh chỉnh dung lượng chuẩn <6MB",
        )
        .await?;
    }

    // Extract square WebP thumbnail frame (with PNG -> Rust libwebp fallback if FFmpeg lacks libwebp)
    let thumb_ss = if duration > 1.5 { "0.8" } else { "0.0" };
    let mut thumb_cmd = Command::new(&ffmpeg);
    thumb_cmd
        .args([
            "-y",
            "-ss",
            thumb_ss,
            "-i",
            &out_video.to_string_lossy(),
            "-vframes",
            "1",
            "-vf",
            "crop='min(iw,ih)':'min(iw,ih)',scale=720:720",
            "-q:v",
            "84",
            &out_thumb.to_string_lossy(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    configure_hidden_command(&mut thumb_cmd);
    let _ = thumb_cmd.status().await;

    let mut thumb_bytes = tokio::fs::read(&out_thumb).await.unwrap_or_default();
    if thumb_bytes.is_empty() {
        let mut png_cmd = Command::new(&ffmpeg);
        png_cmd
            .args([
                "-y",
                "-ss",
                thumb_ss,
                "-i",
                &out_video.to_string_lossy(),
                "-vframes",
                "1",
                "-vf",
                "crop='min(iw,ih)':'min(iw,ih)',scale=720:720",
                &out_thumb_png.to_string_lossy(),
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        configure_hidden_command(&mut png_cmd);
        let _ = png_cmd.status().await;
        if let Ok(png_bytes) = tokio::fs::read(&out_thumb_png).await {
            if let Ok(encoded) =
                tokio::task::spawn_blocking(move || transcode_image_bytes_to_webp(&png_bytes, 84.0))
                    .await
                    .unwrap_or_else(|_| Err(String::new()))
            {
                thumb_bytes = encoded;
            }
        }
    }

    let video_bytes = tokio::fs::read(&out_video)
        .await
        .map_err(|e| format!("Không thể đọc file video sau nén: {e}"))?;

    let _ = tokio::fs::remove_file(&out_video).await;
    let _ = tokio::fs::remove_file(&out_thumb).await;
    let _ = tokio::fs::remove_file(&out_thumb_png).await;

    if video_bytes.len() > HARD_LOCKET_VIDEO_LIMIT_BYTES {
        return Err(
            "Video quá dài nên sau khi nén tối đa vẫn vượt ngưỡng 6 MB của Locket. Hãy cắt ngắn thời lượng đoạn video."
                .into(),
        );
    }

    let _ = app.emit(
        "media:compress-progress",
        CompressProgressPayload {
            percent: 100,
            label: "Xử lý video 1:1 hoàn tất!".into(),
        },
    );

    Ok(CompressedVideoResult {
        size_bytes: video_bytes.len(),
        video_base64: BASE64.encode(&video_bytes),
        thumbnail_base64: BASE64.encode(&thumb_bytes),
        duration_sec: duration,
        codec: codec_name.into(),
    })
}

/// Opens the native OS file picker inside Rust (preventing untrusted WebView code from
/// passing arbitrary paths/FFmpeg flags) and compresses the user-selected video < 6 MB (square 1:1).
#[tauri::command]
pub async fn pick_and_compress_video_for_locket(
    app: AppHandle,
    priority: Option<String>,
    trim_start_sec: Option<f64>,
    trim_duration_sec: Option<f64>,
) -> Result<Option<CompressedVideoResult>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Chọn video cần cắt vuông 1:1 & nén (< 6 MB) cho Locket")
        .add_filter("Video", &["mp4", "mov", "mkv", "webm", "avi", "m4v"])
        .pick_file(move |picked| {
            let _ = tx.send(picked);
        });

    let Some(picked_file) = rx
        .await
        .map_err(|_| "Hộp thoại chọn video đã bị hủy.".to_string())?
    else {
        return Ok(None);
    };
    let raw_path = picked_file
        .into_path()
        .map_err(|e| format!("Không thể truy cập đường dẫn video đã chọn: {e}"))?;
    let canonical = validate_video_input_path(&raw_path)?;

    let res = compress_video_file_internal(
        &app,
        &canonical,
        priority,
        trim_start_sec,
        trim_duration_sec,
    )
    .await?;
    Ok(Some(res))
}

/// Transcodes an in-memory video buffer (such as a Webcam `video/webm` recording or a drag-and-dropped
/// video clip) into an iOS/Android-compatible square `1:1` MP4 (`H.264`/`HEVC` + `AAC`, `< 6 MB`).
#[tauri::command]
pub async fn transcode_video_bytes_for_locket(
    app: AppHandle,
    video_base64: String,
    ext_hint: Option<String>,
    priority: Option<String>,
    trim_start_sec: Option<f64>,
    trim_duration_sec: Option<f64>,
) -> Result<CompressedVideoResult, String> {
    let raw_bytes = tokio::task::spawn_blocking(move || {
        BASE64
            .decode(video_base64.trim())
            .map_err(|e| format!("Không thể giải mã dữ liệu video: {e}"))
    })
    .await
    .map_err(|e| format!("Lỗi luồng giải mã video: {e}"))??;

    if raw_bytes.is_empty() {
        return Err("Dữ liệu video rỗng.".into());
    }
    if raw_bytes.len() > MAX_INLINE_VIDEO_BUFFER_BYTES {
        return Err("Video kéo thả vượt giới hạn bộ đệm 160 MB — hãy dùng nút chọn file FFmpeg.".into());
    }

    let safe_ext = match ext_hint
        .as_deref()
        .unwrap_or("mp4")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "webm" => "webm",
        "mov" => "mov",
        "mkv" => "mkv",
        "avi" => "avi",
        "m4v" => "m4v",
        _ => "mp4",
    };

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_in = std::env::temp_dir().join(format!(
        "locketdesk_buf_{}_{stamp}.{safe_ext}",
        std::process::id()
    ));
    tokio::fs::write(&tmp_in, &raw_bytes)
        .await
        .map_err(|e| format!("Không thể ghi bộ đệm video tạm: {e}"))?;

    let result = compress_video_file_internal(
        &app,
        &tmp_in,
        priority,
        trim_start_sec,
        trim_duration_sec,
    )
    .await;
    let _ = tokio::fs::remove_file(&tmp_in).await;
    result
}

async fn fetch_verified_media_bytes(
    app: &AppHandle,
    http: &HttpState,
    raw_url: &str,
) -> Result<Vec<u8>, String> {
    let validated = validate_allowed_media_url(raw_url)?;

    // Fast path: reuse local content-addressed Smart Cache (`media_cache/<sha256>.bin`) if warm!
    if let Ok(cache_dir) = media_cache_dir(app) {
        let key = hash_media_url(validated.as_str());
        let cached_path = cache_dir.join(format!("{key}.bin"));
        if cached_path.is_file() {
            if let Ok(bytes) = tokio::fs::read(&cached_path).await {
                if detect_media_mime(&bytes).is_some() {
                    return Ok(bytes);
                }
            }
        }
    }

    let resp = http
        .media_client
        .get(validated)
        .timeout(Duration::from_secs(45))
        .send()
        .await
        .map_err(|e| format!("Tải media thất bại: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {} khi tải media", resp.status()));
    }
    if let Some(len) = resp.content_length() {
        if len > MAX_REMOTE_MEDIA_BYTES {
            return Err("File media vượt quá giới hạn an toàn 64 MB.".into());
        }
    }

    let mut buf = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Đọc dữ liệu media thất bại: {e}"))?;
        if (buf.len() as u64).saturating_add(chunk.len() as u64) > MAX_REMOTE_MEDIA_BYTES {
            return Err("File media vượt quá giới hạn an toàn 64 MB.".into());
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

/// Bulk-exports a filtered list of Locket moments (photos & videos + JSON metadata manifest)
/// into a single user-selected `.zip` archive on disk.
#[tauri::command]
pub async fn export_moments_archive(
    app: AppHandle,
    state: State<'_, HttpState>,
    entries: Vec<BulkExportMomentEntry>,
    suggested_archive_name: Option<String>,
) -> Result<BulkExportResult, String> {
    if entries.is_empty() {
        return Err("Danh sách khoảnh khắc cần sao lưu đang trống.".into());
    }
    if entries.len() > MAX_BULK_EXPORT_ITEMS {
        return Err(format!(
            "Mỗi lần sao lưu tối đa {MAX_BULK_EXPORT_ITEMS} khoảnh khắc."
        ));
    }

    let default_zip = sanitize_suggested_filename(
        suggested_archive_name
            .as_deref()
            .unwrap_or("LocketDesk_Backup.zip"),
    );
    let default_zip = if default_zip.to_ascii_lowercase().ends_with(".zip") {
        default_zip
    } else {
        format!("{default_zip}.zip")
    };

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Lưu gói sao lưu kỷ niệm Locket (.zip)")
        .set_file_name(&default_zip)
        .add_filter("ZIP Archive", &["zip"])
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });

    let Some(picked_dest) = rx
        .await
        .map_err(|_| "Hộp thoại sao lưu đã bị hủy.".to_string())?
    else {
        return Ok(BulkExportResult {
            saved: false,
            exported_count: 0,
            skipped_count: 0,
            total_bytes: 0,
            archive_path: None,
        });
    };

    let dest_path = picked_dest
        .into_path()
        .map_err(|e| format!("Không thể truy cập đường dẫn lưu gói ZIP: {e}"))?;

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let mut tmp_os = dest_path.as_os_str().to_os_string();
    tmp_os.push(format!(".locketdesk.{}.{stamp}.tmp", std::process::id()));
    let tmp_path = PathBuf::from(tmp_os);

    let total = entries.len();
    let mut downloaded_items: Vec<(String, Vec<u8>, BulkExportMomentEntry)> =
        Vec::with_capacity(total);
    let mut used_names = HashSet::new();
    let mut skipped_count: usize = 0;
    let mut total_bytes: u64 = 0;

    for (idx, item) in entries.into_iter().enumerate() {
        let completed = idx + 1;
        let percent = ((completed * 100) / total).min(99) as u8;
        let who = item
            .author_name
            .as_deref()
            .unwrap_or("Locket")
            .chars()
            .take(32)
            .collect::<String>();
        let _ = app.emit(
            "media:export-progress",
            BulkExportProgressPayload {
                completed,
                total,
                percent,
                current_label: format!("Đang tải ({completed}/{total}) · {who}"),
            },
        );

        match fetch_verified_media_bytes(&app, &state, &item.url).await {
            Ok(bytes) if !bytes.is_empty() => {
                total_bytes = total_bytes.saturating_add(bytes.len() as u64);
                let entry_name = deduplicate_zip_entry_name(&item.suggested_filename, &mut used_names);
                downloaded_items.push((entry_name, bytes, item));
            }
            _ => {
                skipped_count += 1;
            }
        }
    }

    if downloaded_items.is_empty() {
        return Err("Không tải được media nào hợp lệ để đóng gói sao lưu.".into());
    }

    let tmp_clone = tmp_path.clone();
    let exported_count = downloaded_items.len();

    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let file = std::fs::File::create(&tmp_clone)
            .map_err(|e| format!("Không thể tạo file ZIP tạm: {e}"))?;
        let mut zip = ZipWriter::new(file);
        // Media files (.webp, .mp4) are already compressed -> `Stored` writes instantly without re-deflating
        let media_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        let text_opts =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let mut manifest_rows = Vec::with_capacity(downloaded_items.len());

        for (filename, bytes, meta) in downloaded_items {
            zip.start_file(format!("moments/{filename}"), media_opts)
                .map_err(|e| format!("Lỗi tạo mục trong ZIP: {e}"))?;
            zip.write_all(&bytes)
                .map_err(|e| format!("Lỗi ghi dữ liệu vào ZIP: {e}"))?;

            manifest_rows.push(serde_json::json!({
                "file": format!("moments/{filename}"),
                "momentUid": meta.moment_uid,
                "author": meta.author_name,
                "caption": meta.caption,
                "createdAt": meta.created_at_iso,
                "kind": if meta.is_video { "video" } else { "photo" },
                "bytes": bytes.len(),
            }));
        }

        let manifest_json = serde_json::to_string_pretty(&serde_json::json!({
            "exportedBy": "LocketDesk",
            "exportedAtUnixMs": stamp,
            "totalExported": exported_count,
            "skipped": skipped_count,
            "items": manifest_rows,
        }))
        .unwrap_or_else(|_| "{}".to_string());

        zip.start_file("manifest.json", text_opts)
            .map_err(|e| format!("Lỗi ghi manifest.json: {e}"))?;
        zip.write_all(manifest_json.as_bytes())
            .map_err(|e| format!("Lỗi ghi nội dung manifest.json: {e}"))?;

        zip.finish()
            .map_err(|e| format!("Không thể hoàn tất đóng gói ZIP: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Lỗi luồng đóng gói ZIP: {e}"))??;

    if let Err(e) = tokio::fs::rename(&tmp_path, &dest_path).await {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(format!("Không thể lưu gói sao lưu ZIP: {e}"));
    }

    let _ = app.emit(
        "media:export-progress",
        BulkExportProgressPayload {
            completed: total,
            total,
            percent: 100,
            current_label: "Sao lưu hoàn tất!".into(),
        },
    );

    Ok(BulkExportResult {
        saved: true,
        exported_count,
        skipped_count,
        total_bytes,
        archive_path: Some(dest_path.to_string_lossy().to_string()),
    })
}

/// Probes the current OS media session (Windows GSMTC / Linux MPRIS `playerctl`) to grab
/// the currently playing track & artist for 1-click "Now Playing" Locket overlays in Studio.
#[tauri::command]
pub async fn detect_now_playing_media() -> Result<Option<NowPlayingMedia>, String> {
    #[cfg(target_os = "windows")]
    {
        let script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await-WinRt($op, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait(1800) | Out-Null
  return $t.Result
}
$mgr = Await-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if (-not $mgr) { exit 0 }
$sess = $mgr.GetCurrentSession()
if (-not $sess) { exit 0 }
$props = Await-WinRt ($sess.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
if (-not $props -or -not $props.Title) { exit 0 }
@{ title = [string]$props.Title; artist = [string]$props.Artist; sourceApp = [string]$sess.SourceAppUserModelId } | ConvertTo-Json -Compress
"#;
        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", script])
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        configure_hidden_command(&mut cmd);

        let Ok(Ok(out)) = tokio::time::timeout(Duration::from_millis(2600), cmd.output()).await
        else {
            return Ok(None);
        };
        if !out.status.success() {
            return Ok(None);
        }
        let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if raw.is_empty() {
            return Ok(None);
        }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            return Ok(None);
        };
        let title = val
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if title.is_empty() {
            return Ok(None);
        }
        let artist = val
            .get("artist")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let source_app = val
            .get("sourceApp")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        return Ok(Some(NowPlayingMedia {
            title,
            artist,
            source_app,
        }));
    }

    #[cfg(target_os = "linux")]
    {
        let mut cmd = Command::new("playerctl");
        cmd.args(["metadata", "--format", "{{title}}\t{{artist}}\t{{playerName}}"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let Ok(Ok(out)) = tokio::time::timeout(Duration::from_millis(1500), cmd.output()).await
        else {
            return Ok(None);
        };
        if !out.status.success() {
            return Ok(None);
        }
        let line = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if line.is_empty() {
            return Ok(None);
        }
        let mut parts = line.splitn(3, '\t');
        let title = parts.next().unwrap_or("").trim().to_string();
        if title.is_empty() {
            return Ok(None);
        }
        let artist = parts.next().unwrap_or("").trim().to_string();
        let source_app = parts
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        return Ok(Some(NowPlayingMedia {
            title,
            artist,
            source_app,
        }));
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(None)
    }
}

/// Validates that `url` points to a trusted Locket/Firebase media CDN, asks the user
/// for the destination path via the native OS Save Dialog (blocking arbitrary file writes),
/// and streams the download with a hard 64 MB cap.
#[tauri::command]
pub async fn pick_and_save_remote_media(
    app: AppHandle,
    state: State<'_, HttpState>,
    url: String,
    suggested_filename: String,
) -> Result<bool, String> {
    let validated_url = validate_allowed_media_url(&url)?;
    let safe_name = sanitize_suggested_filename(&suggested_filename);

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Lưu ảnh / video Locket")
        .set_file_name(&safe_name)
        .save_file(move |picked| {
            let _ = tx.send(picked);
        });

    let Some(picked_dest) = rx
        .await
        .map_err(|_| "Hộp thoại lưu file đã bị hủy.".to_string())?
    else {
        return Ok(false);
    };
    let dest_path = picked_dest
        .into_path()
        .map_err(|e| format!("Không thể truy cập đường dẫn lưu file: {e}"))?;

    let bytes = fetch_verified_media_bytes(&app, &state, validated_url.as_str()).await?;

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let mut tmp_os = dest_path.as_os_str().to_os_string();
    tmp_os.push(format!(".locketdesk.{}.{stamp}.tmp", std::process::id()));
    let tmp_path = PathBuf::from(tmp_os);

    let mut file = tokio::fs::File::create(&tmp_path)
        .await
        .map_err(|e| format!("Không thể tạo file tạm: {e}"))?;
    if let Err(e) = file.write_all(&bytes).await {
        drop(file);
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(format!("Không thể ghi file: {e}"));
    }
    if let Err(e) = file.flush().await {
        drop(file);
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(format!("Không thể đồng bộ dữ liệu file: {e}"));
    }
    drop(file);

    if let Err(e) = tokio::fs::rename(&tmp_path, &dest_path).await {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(format!("Không thể lưu file tới vị trí đã chọn: {e}"));
    }

    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn transcodes_png_to_valid_lossy_webp() {
        let mut rgba = image::RgbaImage::new(64, 64);
        for (x, y, px) in rgba.enumerate_pixels_mut() {
            *px = image::Rgba([(x * 4) as u8, (y * 4) as u8, 180, 255]);
        }
        let mut png_bytes = Vec::new();
        image::DynamicImage::ImageRgba8(rgba)
            .write_to(&mut Cursor::new(&mut png_bytes), image::ImageFormat::Png)
            .expect("encode sample PNG");

        let webp_bytes = transcode_image_bytes_to_webp(&png_bytes, 88.0).expect("encode WebP");
        assert!(webp_bytes.len() > 16);
        assert_eq!(&webp_bytes[0..4], b"RIFF");
        assert_eq!(&webp_bytes[8..12], b"WEBP");
    }

    #[test]
    fn rejects_empty_and_invalid_image_buffers() {
        assert!(transcode_image_bytes_to_webp(&[], 85.0).is_err());
        assert!(transcode_image_bytes_to_webp(b"not-an-image", 85.0).is_err());
    }

    #[test]
    fn sanitizes_suggested_filenames_against_traversal() {
        assert_eq!(sanitize_suggested_filename("../../.bashrc"), "bashrc");
        assert_eq!(
            sanitize_suggested_filename("C:\\Users\\evil\\..\\startup.bat"),
            "startup.bat"
        );
        assert_eq!(
            sanitize_suggested_filename("locket_abc123.mp4"),
            "locket_abc123.mp4"
        );
        assert_eq!(sanitize_suggested_filename("..."), "locket_media.webp");
    }

    #[test]
    fn deduplicates_bulk_zip_entry_filenames_cleanly() {
        let mut used = HashSet::new();
        assert_eq!(
            deduplicate_zip_entry_name("2026-12-24_Alex.webp", &mut used),
            "2026-12-24_Alex.webp"
        );
        assert_eq!(
            deduplicate_zip_entry_name("2026-12-24_Alex.webp", &mut used),
            "2026-12-24_Alex_2.webp"
        );
        assert_eq!(
            deduplicate_zip_entry_name("2026-12-24_alex.webp", &mut used),
            "2026-12-24_alex_3.webp"
        );
    }

    #[test]
    fn rejects_missing_or_directory_video_inputs() {
        assert!(validate_video_input_path(Path::new("/nonexistent/video.mp4")).is_err());
        assert!(validate_video_input_path(&std::env::temp_dir()).is_err());
    }
}
