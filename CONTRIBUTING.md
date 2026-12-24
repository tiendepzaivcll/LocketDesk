# Contributing to LocketDesk

Contributions, bug reports, and architecture suggestions are welcome!

## Prerequisites

- [Bun](https://bun.sh/) `1.2+`
- [Rust](https://rustup.rs/) `1.80+` + MSVC Build Tools (Windows 10/11)
- [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (pre-installed on Windows 11)
- *(Optional)* `ffmpeg` in `PATH` for automatic `< 6 MB` H.265/H.264 video compression

## Local Setup

```bash
bun install
bun run verify
```

To launch the native desktop app + widget in development mode:

```powershell
bun run desktop:tauri
```

## Engineering Standards

1. **Zero `any` & Strict TypeScript:** Both `tsconfig.json` and `apps/desktop/tsconfig.json` enforce `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`.
2. **Code Formatting & Linting:** Run `bun run lint:fix` and ensure `bun run verify` exits with code `0` before opening a PR.
3. **Never Commit Secrets or Proprietary Assets:** Do not commit `.env`, session files, API keys, or `.apk` binaries.
4. **Root-Cause Fixes:** Include unit/regression tests in `packages/core/tests/` for protocol, parsing, or state changes.
