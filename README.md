<p align="center">
  <img src="./apps/desktop/src-tauri/icons/icon.png" alt="LocketDesk" width="88" height="88" />
</p>

<h1 align="center">LocketDesk</h1>

<p align="center">
  <strong>Native desktop client &amp; desktop-pinned widget for Windows &amp; Ubuntu, compatible with Locket Camera.</strong><br/>
  <sub>Maintained &amp; enhanced by <strong>Nguyễn Mạnh Tiến</strong> (<a href="https://github.com/tiendepzaivcll">@tiendepzaivcll</a>)</sub>
</p>

<p align="center">
  <a href="https://github.com/tiendepzaivcll/LocketDesk/releases/latest"><img src="https://img.shields.io/github/v/release/tiendepzaivcll/LocketDesk?style=flat-square&color=F5B700&label=Release" alt="Latest Release" /></a>
  <a href="https://github.com/tiendepzaivcll/LocketDesk/actions/workflows/ci.yml"><img src="https://github.com/tiendepzaivcll/LocketDesk/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-F5B700.svg?style=flat-square" alt="MIT License" /></a>
  <a href="https://v2.tauri.app"><img src="https://img.shields.io/badge/Tauri-v2-24C8DB.svg?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" /></a>
  <a href="https://www.rust-lang.org"><img src="https://img.shields.io/badge/Rust-Native-DEA584.svg?style=flat-square&logo=rust&logoColor=black" alt="Rust" /></a>
</p>

<p align="center">
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.vi.md">Tiếng Việt</a> ·
  <a href="./docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="./docs/PROTOCOL.md">Protocol</a> ·
  <a href="./docs/SETUP_API_KEY.md">API Key Setup</a> ·
  <a href="./SECURITY.md">Security</a> ·
  <a href="https://github.com/tiendepzaivcll/LocketDesk/releases/latest"><strong>Download</strong></a>
</p>

<br />

<p align="center">
  <img src="./docs/assets/feed-preview.jpg" alt="LocketDesk main desktop feed" width="92%" />
</p>

<p align="center">
  <img src="./docs/assets/widget-preview.jpg" alt="LocketDesk Desktop Widget" width="380" />
</p>

---

## Highlights in LocketDesk v2.1.0

- **1-Click Bulk Memory Backup (`Sao lưu ZIP`):** Export all moments or any filtered friend's history into a clean `.zip` archive (`YYYY-MM-DD_HH-mm_Author_Id.webp/.mp4` + `manifest.json`), reusing local SSD cache for instant packaging.
- **Studio Smart Overlays (Now Playing · 1–5★ Review · Live Timestamp):**
  - 1-click OS media session detection (Windows GSMTC / Linux `playerctl`) to pull your currently playing Spotify / YouTube Music / Apple Music track straight onto Locket (`caption:music`).
  - Native 1–5 ★ Star Review composer (`caption:review`) and live clock pill (`caption:time`).
- **Inline Drag-and-Drop Video Trimming, Square `1:1` Encoding &amp; iOS Webcam Transcoding:**
  - Drop `&gt; 6 MB` videos directly into Studio to trim (`10s / 15s / 30s`) and compress into square `1:1` `&lt; 6 MB` MP4 with automatic overshoot protection.
  - Automatic Webcam `WebM` → `H.264/HEVC MP4` (`+faststart`) transcoding so iPhone friends never hit unplayable WebM containers.
- **Smart Cache 2.1 with Disk Video Streaming (`HTTP 206 Partial Content`):** Caches both images and short `.mp4`/`.webm` clips via `kfmedia://` with byte-range streaming.
- **Multi-Account Background Notifications:** Passively checks unread incoming chat messages across secondary accounts stored in the encrypted DPAPI/Keyring vault.
- **Desktop-Pinned Widget &amp; Verified Updater:** `HWND_BOTTOM` desktop pinning, clean-room BYOK key extraction, and GitHub Releases auto-updater with `SHA-256` &amp; optional `Ed25519` signature verification.

---

## Download

Grab the latest installers from **[GitHub Releases](https://github.com/tiendepzaivcll/LocketDesk/releases/latest)**:
- **Windows 10 / 11 (x64):** `LocketDesk_2.1.0_x64-setup.exe` (recommended) or `.msi`
- **Ubuntu 22.04 / 24.04+ (x64):** `LocketDesk_2.1.0_amd64.deb` or `.AppImage`

---

## Build from Source

Requires [Bun](https://bun.sh) 1.2+, [Rust](https://rustup.rs) stable, and MSVC Build Tools (Windows) or WebKitGTK/GTK3 (Ubuntu).

```bash
git clone https://github.com/tiendepzaivcll/LocketDesk.git
cd LocketDesk
bun install
bun run verify
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
bun run desktop:tauri
bun run --cwd apps/desktop tauri:build
```

---

## License &amp; Attribution

- **LocketDesk** is maintained by **Nguyễn Mạnh Tiến** ([@tiendepzaivcll](https://github.com/tiendepzaivcll)) under the [MIT License](./LICENSE).
- Forked and extended under the MIT License from Keepframe (`Lê Đức`), with caption preset references from `locketlam` (see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)).
- Independent open-source project, not affiliated with or endorsed by Locket Labs, Inc.
