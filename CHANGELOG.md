# Changelog

All notable changes to **LocketDesk** will be documented in this file.

## [2.1.0] - 2026-12-24 — LocketDesk Edition (Nguyễn Mạnh Tiến)

### Added
- **Bulk Archive Backup (`export_moments_archive` + Feed `Sao lưu ZIP`):** One-click `.zip` archive export of all filtered moments (All, My Moments, or per-friend) with clean `YYYY-MM-DD_HH-mm_Author_Id.webp/.mp4` filenames, `manifest.json` metadata, zero-recompression `Stored` streaming, and instant local `kfmedia://` disk-cache reuse.
- **Studio Smart Overlays (`Nhạc đang nghe` / `Đánh giá Sao ★` / `Đồng hồ`):**
  - Native OS Now-Playing detector (`detect_now_playing_media` via Windows `GlobalSystemMediaTransportControlsSessionManager` & Linux `playerctl`) for 1-click Spotify / YouTube Music / Apple Music `caption:music` overlays.
  - Interactive 1–5 ★ Star Review composer (`caption:review`) and live timestamp pill (`caption:time`).
- **Inline Video Trim & Square `1:1` FFmpeg Pipeline (`transcode_video_bytes_for_locket`):**
  - Drag-and-dropping a `> 6 MB` video directly into Studio now opens an inline Start / Duration trimmer and 1:1 `<= 1080×1080` compressor with automatic `< 5.95 MB` overshoot retry.
  - Automatic Webcam `video/webm` → `H.264/HEVC MP4` (`+faststart`, `yuv420p`) conversion before upload so iOS Locket devices play webcam clips reliably.
- **Smart Cache 2.1 Video Streaming (`HTTP 206 Partial Content`):** Extended `kfmedia://` custom protocol to cache short `.mp4`/`.webm` Locket videos on SSD with full `Range: bytes=start-end` byte-range streaming across Feed, Lightbox, and Desktop Widget.
- **Background Multi-Account Vault Notifications:** Polls unread incoming chat threads across secondary saved accounts in the encrypted vault without interrupting the active session.
- **Ed25519 Detached Checksum Signature Verification (`updater.rs`):** Added `ring` Ed25519 cryptographic signature verification support (`SHA256SUMS.txt.sig`) alongside mandatory `SHA-256` verification, configured for `tiendepzaivcll/LocketDesk`.

### Fixed
- Fixed background delta sync (`runDeltaSync`) dropping moments `2..6` and their notifications when multiple moments arrive within the same poll interval.
- Replaced fragile Win32 window-title `FindWindowW` single-instance wakeup with a per-user Win32 Named Event (`Local\LocketDesk_FocusEvent_v1`) that reliably restores from System Tray and emits `app:main-visibility` to unfreeze UI animations.
- Suppressed transient console window flashes during Windows FFmpeg probe/thumbnail invocations (`CREATE_NO_WINDOW`).

## [2.0.1] - 2026-12-20

### Performance & Battery Optimization
- **Slashed Idle GPU (~70.9% → ~0–2%) & CPU (~19.2% → ~0–2%) across WebView2 Main + Widget:**
  - Replaced continuous 60–144 FPS animated SVG `<g>` fairy lights (`NoelStringLights`, `NoelWidgetLights`) with crisp static warm radial-bokeh SVG accents.
  - Removed falling snow from Desktop Widget 2.0 (`NoelWidgetSnow`) so the transparent DWM-composited widget draws **0 frames/sec** when idle while keeping frost corners, snowdrift cap, Santa hat, and warm fairy lights.
  - Switched Desktop Widget video moments to a **static cached poster + Play badge** by default, playing `<video>` smoothly only on hover and pausing/returning to static poster when the cursor leaves or display locks.
  - Eliminated expensive `backdrop-filter: blur(...)` readbacks over transparent DWM Widget overlays, 120–240 `FeedView` grid card overlays, `MomentMediaFrame` video controls, `RollcallView` cards, `StudioView` preview badges, and `ChatView` header/controls.
  - Stripped `filter: blur()`, `box-shadow`, and `will-change` from Main window Noel snowflakes, trimmed flake density cleanly, and removed duplicate `@keyframes kfWidgetSnowFall` CSS.
  - Converted `.kf-shimmer` skeleton loading from CPU-painted `background-position` to compositor-only `transform: translate3d(...)`.
- **Background Power Saving & Window/Tab Lifecycle Throttling:**
  - Added Rust `app:main-visibility` events across startup `--background`, System Tray hide, Tray/Notification/Single-instance restore, plus `visibilitychange` & `blur`/`focus` listeners to freeze all CSS animations (`html.kf-anim-paused`) and pause Feed `<video>` decoding whenever the window is hidden, minimized, or unfocused.
  - Suspended `ChatView` per-conversation WebSocket & fallback polling while the Chat tab is inactive (background delta sync continues delivering unread badges and native desktop notifications).
  - Fingerprinted conversation delta sync in `client-context.tsx` to avoid redundant IndexedDB writes when nothing changed.
  - Added `content-visibility: auto` (`kf-grid-card`) offscreen virtualization on Feed grid cards, `React.memo` on `SmartMediaImage`, and a `1,200`-entry FIFO cap on in-memory URL caches (`media-cache.ts`) for flat RAM across multi-day tray sessions.
  - Added `[profile.release]` (`opt-level = "s"`, `lto = "thin"`, `codegen-units = 1`, `strip = "symbols"`) to `apps/desktop/src-tauri/Cargo.toml` for smaller, leaner Windows & Ubuntu native binaries.

## [2.0.0] - 2026-12-19

### Added
- **In-App Verified Auto-Updater (`updater.rs` + `UpdateModal.tsx`):** Checks GitHub Releases over a strict HTTPS allowlist, validates `SHA256SUMS.txt` before applying (`NSIS` / `MSI` on Windows, atomic `AppImage` replacement on Linux, guided `apt` command for `.deb`), and exposes a safe cache-folder opener.
- **Multi-Account Encrypted Vault & Real-Time Supervisor:** Seamless switching across multiple saved Locket accounts (`AccountSwitcher.tsx`, `storage.rs`), persistent native WebSocket supervisor with auto-reconnect/token refresh (`ws.rs`), and rich native desktop notifications (`notifications.rs` — Windows Toast XML & Linux `notify-rust` via pure-Rust `zbus`).
- **Desktop Widget 2.0 (`WidgetView.tsx` + `widget-helpers.ts`):** `S / M / L` size presets, `Obsidian` / `Polaroid` / `Ambient` frames, searchable VIP friend pinning with automatic history fetching, Zen auto-hide mode, auto-slideshow, and inline quick reply.
- **Smart Cache 2.0 (3-Layer Local-First):** Content-addressed Rust `kfmedia://` disk LRU image cache (`media_cache.rs`, 200 MB default, 50–1024 MB configurable) with SSRF allowlist & magic-byte validation, Dexie v2 tables for chat threads & weekly Rollcall, and predictive adjacent-frame prefetching (`SmartMediaImage.tsx`).
- **Obsidian Darkroom Redesign:** Borderless Story-avatar friend rail with edge fades & centered scroll arrows, date-grouped contact sheet, Leica Lightbox 2.0 + Filmstrip scrubber, interactive 1:1 Studio pan/zoom crop, `Ctrl+K` Command Palette & `?` Shortcuts modal, offline QR invite cards (`uqr`), and a 2-column Settings Control Center.
- **Seasonal `Noel Ấm Áp` Theme (`NoelDecorations.tsx`):** Evergreen pine dark palette, organic procedural non-repeating snowdrifts (seeded Fritsch–Carlson monotone cubic Bézier measured via `ResizeObserver`), aspect-ratio-safe `1:1` crystalline corner frost, velvet-shaded curved Santa hat, two-layer parallax micro-snowfall, Snowglobe Widget accents, and 3 one-click holiday caption gradients in Studio.
- **FFmpeg Status Probe (`check_ffmpeg_status`):** Silently adapts Studio UI when FFmpeg is installed while keeping direct uploads simple for photos & videos `<= 6 MB`.

### Fixed
- Suppressed raw hex color tokens (`#6F7968`) leaking into moment captions and deduplicated review overlay star ratings (`parseReviewOverlay`).
- Fixed Studio caption preset switching so replacing one preset with another updates both gradient color and text cleanly.
- Removed `.slice(0, 14)` cap in Widget VIP pinning so all friends remain searchable and selectable.
- Fixed rounded pill focus outline on Widget inline reply, hid intrusive right scrollbars globally, and removed duplicate desktop `Bảng tin` topbar heading.
- Updated `README.md` / `README.vi.md` download links from `v1.0.0` to `v2.0.0`.

## [1.1.0] - 2026-12-18

### Added
- **Ubuntu 22.04 / 24.04+ (x64) Desktop Support:** Linux GTK/AppIndicator tray, XDG autostart entry, native libwebp fallback, session-type detection (X11/XWayland vs GNOME Wayland), and dual-OS GitHub Actions release pipeline publishing `.deb`, `.AppImage`, `.exe`, `.msi`, and `SHA256SUMS.txt`.

### Security
- **P0-1:** Enforced strict HTTPS & WSS allowlists, redirect validation, `Host` header stripping, and payload caps in Rust HTTP/WS bridges.
- **P0-2:** Enabled strict production CSP and Vite-HMR-safe `devCsp` in `tauri.conf.json`.
- **P0-3:** Replaced arbitrary-path IPC commands with Rust-dialog-bound pickers and removed frontend dialog capability.
- **P0-4:** Encrypted `session.json` at rest using Windows DPAPI and Linux Secret Service + AES-256-GCM with seamless legacy migration.
- **P1-1:** Sanitized untrusted overlay CSS colors and remote media URLs with `referrerPolicy="no-referrer"` across views.
- **P1-2:** Gated CWD `.env`/`.keepframe-session.json` fallback to debug builds only (`CWE-426`).
- **P1-3:** Validated Firestore IDs/paths and callable endpoints against traversal & query injection.
- **P1-4:** Migrated Dexie cache to `keepframe_cache_v2` with composite `[ownerUid+*]` keys and instant peer purge on remove/block.
- **P2:** Added bounded ZIP reader (250 MB scan budget) and hardened Vite dev bridge.

## [1.0.0] - 2026-12-16

### Added
- **Universal TypeScript SDK (`@keepframe/core`):** 5-layer client covering Firebase Auth (Email+Password, Phone+Password, Phone+SMS OTP with single-flight JWT refresh), Named Firestore DB (`locket/history`) cursor pagination, Storage 2-step Resumable Upload, Direct Chat + WebSocket config, Friends/Requests/Blocks, and Rollcall with single-flight deduplication, TTL cache, and 5xx backoff.
- **Native Windows Desktop App (`@keepframe/desktop` — Tauri v2 + Rust + React 19):**
  - Dual PC Feed layouts switchable in Settings (**Split Inspector** & **Date-Grouped Gallery + Ambient Lightbox**), infinite 30+30 lazy loading, and dedicated **`Của tôi` (My Moments)** filter with viewer/reaction drawer and 2-step delete confirmation.
  - **Android-Style Desktop Widget (`356×384`):** Full-bleed rounded frame with corner author avatar, Win32 `GWLP_HWNDPARENT` + `HWND_BOTTOM` desktop pinning surviving `Win+D`, DWM frameless rendering (`DWMWCP_DONOTROUND` + `DWMWA_COLOR_NONE`), drag lock, position persistence, mouse-wheel browsing, and quick reactions.
  - **Clean-Room BYOK Setup:** 1-click local Firebase client API key extractor supporting official `.apk`, `.xapk`, and `.apkm` packages plus manual key entry saved to `%APPDATA%\com.keepframe.desktop\config.json`.
  - **Real-Time 1-1 Chat:** Native Rust WebSocket (`tokio-tungstenite`), smart scroll focus lock while reading history, message recall, reactions, and Ghost Mode.
  - **Studio Composer:** Webcam capture, image/video upload with FFmpeg `< 6 MB` H.265/H.264 compression, and 158+ caption presets + custom gradients.
  - **Weekly Rollcall:** Week-bounded navigation (preventing future-week queries), date range labels, comments, comment likes, reactions, and own-post deletion.
  - **Performance & Reliability:** Win32 Single-Instance Mutex, Dexie IndexedDB local-first cache, route code-splitting (`73 kB` entry / `9 kB` widget), `React.memo` feed cards, `AppErrorBoundary`, and Apple SF Symbol to SVG vector mapping.
- **Verification CLI (`@keepframe/cli`)** and **29 automated unit tests**.
- **CI/CD Pipelines:** GitHub Actions CI (`ci.yml`) and automated tagged Windows installer releases (`release.yml`).