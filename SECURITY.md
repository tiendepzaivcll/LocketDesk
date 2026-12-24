# Security Policy

## Local-First & Zero-Intermediary Guarantee

Keepframe is designed as a **100% client-side desktop application**:

- **No third-party relay servers:** All network calls go directly from your machine to Firebase and Locket's official backend endpoints using Rust `reqwest` + `rustls`.
- **No bundled third-party API keys:** Keepframe uses a clean-room **Bring Your Own Key (BYOK)** model. Your API key and session tokens are stored strictly locally in `%APPDATA%\com.keepframe.desktop\` (`config.json` and `session.json`).
- **Offline APK inspection:** When using the 1-click APK API key extractor, the selected `.apk` / `.xapk` / `.apkm` file is read purely in local memory via Rust `zip` with strict entry size and recursion limits; the file is never uploaded anywhere.
- **No data collection / Privacy Policy:** Keepframe does not collect, store, sell, or transmit personal analytics, usage telemetry, or account credentials to any developer-controlled server.

## Reporting a Vulnerability

If you discover a security issue in Keepframe (for example, accidental token logging, IPC privilege escalation, or local storage exposure), please report it privately via GitHub Security Advisories or contact the author directly via [leducisme.cv](https://leducisme.cv) rather than opening a public issue.
