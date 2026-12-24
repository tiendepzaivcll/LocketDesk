# Third-Party Notices & Attributions

Keepframe builds upon the open-source ecosystem and acknowledges the following projects and licenses.

---

## 1. Protocol Reference & Caption Preset Catalog

### `locketlam`
- **Repository:** https://github.com/leanhminh2104/locketlam
- **License:** MIT License (`Copyright (c) 2026 LAMDev x DaLyMMO.com`)
- **Scope Used / Referenced:**
  - Caption preset catalog (`packages/core/src/data/caption-presets.json`).
  - Documented runtime protocol details (iOS client headers, Protobuf `Int64Value` wrapping, Google Resumable Upload flow, and `\u200b` standalone moment share convention).
- **Independent Keepframe Engineering:**
  - The entire Keepframe monorepo (`@keepframe/core`, `@keepframe/cli`, `@keepframe/desktop`), TypeScript 5-layer SDK, Named Firestore DB (`locket/history`) cursor pagination, Phone + SMS OTP auth, Rollcall resilience client (single-flight + cache + 5xx backoff), Rust/Tauri v2 backend, Win32 desktop-pinned widget engine (`GWLP_HWNDPARENT` / `HWND_BOTTOM` / DWM), local APK BYOK key extractor, Dexie IndexedDB local-first cache, and React 19 + Tailwind CSS v4 desktop UI were designed and written independently from scratch.

---

## 2. Core Open-Source Libraries

| Library | License | Role in Keepframe |
| :--- | :--- | :--- |
| **Tauri v2** | MIT / Apache-2.0 | Native Windows desktop runtime, IPC, tray, multi-window management |
| **React 19** | MIT | Declarative UI layer with lazy route code-splitting |
| **Tailwind CSS v4** | MIT | Design token & utility styling |
| **Dexie.js** | Apache-2.0 | Transactional IndexedDB local-first offline cache |
| **Lucide React** | ISC | Consistent vector iconography & Apple SF Symbol mapping |
| **Zod** | MIT | Strict runtime schema validation for sessions & responses |
| **reqwest + rustls** | MIT / Apache-2.0 | Native TLS HTTP client with connection pooling |
| **tokio-tungstenite** | MIT | Native async WebSocket client for real-time 1-1 chat |
| **windows-sys** | MIT / Apache-2.0 | Direct Win32 FFI (`GWLP_HWNDPARENT`, `SetWindowSubclass`, DWM, Mutex) |
| **zip (Rust)** | MIT | Pure-Rust local archive reader for clean-room BYOK APK extraction |
| **Biome** | MIT / Apache-2.0 | Fast linting and formatting |
