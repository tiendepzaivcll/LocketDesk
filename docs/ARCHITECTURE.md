# Keepframe Architecture

Keepframe is structured as a Bun workspace monorepo combining a strict TypeScript protocol SDK, a headless CLI, a React 19 desktop frontend, and a cross-platform Rust/Tauri v2 native host supporting **Windows 10/11** and **Ubuntu / Linux (x64)**.

## 1. Repository Layout

```text
keepframe/
├── packages/
│   └── core/                     # @keepframe/core — Platform-agnostic TypeScript SDK
│       ├── src/
│       │   ├── config/           # Endpoints, BYOK API key resolution, error taxonomy
│       │   ├── http/             # Resilient fetch client, retry & token refresh middleware
│       │   ├── modules/          # auth, feed, firestore, media, chat, friends, rollcall
│       │   ├── data/             # Overlay caption presets (MIT-attributed)
│       │   └── storage/          # Pluggable session storage adapters
│       └── tests/                # Deterministic Bun unit tests
├── apps/
│   ├── cli/                      # @keepframe/cli — Headless CLI for diagnostics & scripting
│   └── desktop/                  # @keepframe/desktop — Tauri v2 + React 19 desktop app
│       ├── src/
│       │   ├── components/       # AppShell, AppErrorBoundary, OverlayPill, Avatar, Icons
│       │   ├── lib/              # client-context, cache-db (Dexie), runtime bridge, media-utils
│       │   ├── views/            # LoginView, FeedView, StudioView, ChatView, FriendsView,
│       │   │                     # RollcallView, SettingsView, WidgetView
│       │   └── styles/           # Semantic CSS tokens & commercial dark UI styles
│       └── src-tauri/            # Native Rust host (Win32 pinning, Mutex, Tray, APK extractor)
├── docs/                         # Technical documentation (Architecture, Protocol, Setup)
└── .github/                      # CI verification & automated Windows release workflows
```

## 2. Multi-Window & Cross-Platform Desktop Widget Model

Keepframe runs two distinct WebView windows (WebView2 on Windows, WebKitGTK 4.1 on Ubuntu/Linux) managed by a single unified Rust host (`apps/desktop/src-tauri/`):

1. **Main Window (`main`)**: Full desktop client (`Feed`, `Rollcall`, `Studio`, `Chat`, `Friends`, `Settings`). Closing the window hides it to the system tray when background mode is active so the desktop widget remains alive.
2. **Desktop Widget (`widget`, `356×384`)**: Frameless, rounded-corner full-bleed photo frame with a subtle corner author avatar and hover-only interaction bar.

### Native OS Integration (`apps/desktop/src-tauri/src/windows.rs` & `main.rs`)

- **Windows (`#[cfg(target_os = "windows")]`)**:
  - **Desktop Pinning Mode**: Uses Win32 APIs (`FindWindowW` / `EnumWindows` for `SHELLDLL_DefView` & `WorkerW`, `SetWindowLongPtrW(GWLP_HWNDPARENT)`, `SetWindowPos(HWND_BOTTOM)`, and DWM styling) so the widget stays anchored on the desktop wallpaper layer behind regular windows and survives `Win+D` / `Show Desktop` transitions.
  - **Single-Instance Mutex**: Acquires `Local\Keepframe_SingleInstance_v1` at startup.
  - **Autostart**: Writes/removes `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Keepframe` with `--background`.
- **Ubuntu / Linux (`#[cfg(target_os = "linux")]`)**:
  - **WebKitGTK Safety Guard (`main.rs`)**: Automatically sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Wayland or NVIDIA GPUs before GTK init (overridable via `KEEPFRAME_ENABLE_DMABUF=1`) to prevent WebKitGTK 2.42+ blank screens and Wayland `Error 71` crashes, and supports opt-in XWayland via `KEEPFRAME_FORCE_X11=1`.
  - **Adaptive Wayland vs. X11 Widget Model**: `get_platform_info` reports the live display server (`wayland`, `xwayland`, `x11`) and desktop environment. On X11/XWayland, Keepframe applies GTK3/EWMH `set_always_on_bottom(true)`, `set_visible_on_all_workspaces(true)`, `set_skip_taskbar(true)`, and persists widget coordinates. On GNOME Wayland, Keepframe avoids corrupting saved coordinates with synthetic `(0, 0)` values and surfaces clear session guidance in Settings.
  - **Single-Instance IPC**: Binds a per-user Unix domain socket in `$XDG_RUNTIME_DIR/com.keepframe.desktop/instance.sock` (`0700`/`0600`) so relaunching focuses the active main window without D-Bus fragility.
  - **XDG Autostart**: Writes/removes `~/.config/autostart/keepframe.desktop` with `--background` and prefers `$APPIMAGE` over temporary `/tmp/.mount_*` paths when running from an AppImage.
  - **Native WebP Fallback (`media.rs`)**: Because WebKitGTK silently falls back to PNG on `canvas.toBlob("image/webp")`, `media-utils.ts` validates the 12-byte `RIFF....WEBP` magic header and routes non-WebP blobs through Rust `libwebp` (`encode_image_to_webp`) for identical lossy WebP compression across platforms.
  - **Sensitive Storage Permissions (`storage.rs`)**: Enforces `0600` POSIX permissions on `session.json` and `config.json`.

## 3. Performance & Bundle Engineering

- **Route-Level Code Splitting (`apps/desktop/vite.config.ts`)**:
  - `index.html` routes `main` vs `widget` cleanly through lazy dynamic imports so the widget window never downloads Studio, Chat, Rollcall, or Friends bundles.
  - Main entry chunk stays around **~79 kB**, and the widget chunk stays around **~9 kB**.
- **Render Optimization**:
  - Feed grid cards are wrapped in `React.memo` with stable callbacks so scrolling through 30-item pages or opening the Lightbox never re-renders unaffected cards.
  - `toValidDate` and `hydrateMomentDates` guarantee safe date hydration when restoring cached JSON from IndexedDB or cross-window messages, eliminating blank-screen runtime crashes.
- **Anti-Echo Multi-Window Sync**:
  - Each WebView generates a unique `WINDOW_ID` and broadcasts state changes over `BroadcastChannel("keepframe_sync_v1")`. Receiving windows ignore messages matching their own `WINDOW_ID` to prevent feedback loops during refresh.

## 4. Local-First Data Layer

- **Dexie IndexedDB (`keepframe_cache_v1`)**: Stores cached moments, friend directory entries, and chat rooms locally in the WebView profile.
- **Stale-While-Revalidate UX**: On launch, cached moments appear immediately while background sync pulls fresh pages from Firestore `locket/history` and merges updates deterministically.
- **Safe Error Recovery**: `AppErrorBoundary` wraps the entire React tree to catch unexpected render errors gracefully and provide a 1-click recovery action without taking down the tray host.

## 5. Clean-Room BYOK & Local APK Key Extractor

Keepframe never bundles third-party Firebase API keys in Git or release installers:

1. **Resolution Order**:
   - Desktop app: `%APPDATA%\com.keepframe.desktop\config.json` (Windows) or `~/.local/share/com.keepframe.desktop/config.json` (Ubuntu/Linux, mode `0600`) → `KEEPFRAME_FIREBASE_API_KEY` env → `LOCKET_FIREBASE_API_KEY` fallback.
   - CLI / Core SDK: Explicit constructor option → `KEEPFRAME_FIREBASE_API_KEY` → `LOCKET_FIREBASE_API_KEY`.
2. **Pure-Rust APK/XAPK/APKM Scanner (`apps/desktop/src-tauri/src/storage.rs`)**:
   - Opens the user-selected package locally using the `zip` crate with strict file-size and nesting-depth caps (zip-bomb safe).
   - Scans in priority order: `resources.arsc` / `assets/*.json` → `classes*.dex` → nested `*.apk` archives inside split bundles (`.xapk`, `.apkm`).
   - Matches exact 39-character Firebase client API key boundaries (`AIza[A-Za-z0-9_-]{35}`), persists atomically to `config.json`, and hot-rebuilds `LocketClient` in React context with zero app restart.
