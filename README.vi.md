<p align="center">
  <img src="./apps/desktop/src-tauri/icons/icon.png" alt="LocketDesk" width="88" height="88" />
</p>

<h1 align="center">LocketDesk</h1>

<p align="center">
  <strong>Ứng dụng desktop native &amp; Widget ghim màn hình cho Windows &amp; Ubuntu, tương thích với Locket Camera.</strong><br/>
  <sub>Phát triển &amp; nâng cấp bởi <strong>Nguyễn Mạnh Tiến</strong> (<a href="https://github.com/tiendepzaivcll">@tiendepzaivcll</a>)</sub>
</p>

<p align="center">
  <a href="https://github.com/tiendepzaivcll/LocketDesk/releases/latest"><img src="https://img.shields.io/github/v/release/tiendepzaivcll/LocketDesk?style=flat-square&color=F5B700&label=Release" alt="Latest Release" /></a>
  <a href="https://github.com/tiendepzaivcll/LocketDesk/actions/workflows/ci.yml"><img src="https://github.com/tiendepzaivcll/LocketDesk/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-F5B700.svg?style=flat-square" alt="MIT License" /></a>
  <a href="https://v2.tauri.app"><img src="https://img.shields.io/badge/Tauri-v2-24C8DB.svg?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" /></a>
  <a href="https://www.rust-lang.org"><img src="https://img.shields.io/badge/Rust-Native-DEA584.svg?style=flat-square&logo=rust&logoColor=black" alt="Rust" /></a>
</p>

<p align="center">
  <a href="./README.vi.md"><strong>Tiếng Việt</strong></a> ·
  <a href="./README.md">English</a> ·
  <a href="./docs/ARCHITECTURE.md">Kiến trúc</a> ·
  <a href="./docs/PROTOCOL.md">Giao thức</a> ·
  <a href="./docs/SETUP_API_KEY.md">Hướng dẫn API Key</a> ·
  <a href="./SECURITY.md">Bảo mật</a> ·
  <a href="https://github.com/tiendepzaivcll/LocketDesk/releases/latest"><strong>Tải về</strong></a>
</p>

<br />

<p align="center">
  <img src="./docs/assets/feed-preview.jpg" alt="Giao diện bảng tin LocketDesk" width="92%" />
</p>

<p align="center">
  <img src="./docs/assets/widget-preview.jpg" alt="LocketDesk Desktop Widget" width="380" />
</p>

---

## Điểm mới nổi bật trên LocketDesk v2.1.0

- **Sao lưu toàn bộ kỷ niệm 1 chạm (`Sao lưu ZIP`):** Xuất toàn bộ ảnh &amp; video trên Bảng tin (hoặc lọc riêng theo từng người bạn / `Của tôi`) ra gói `.zip` kèm `manifest.json`, tự đặt tên theo ngày giờ &amp; tận dụng trực tiếp bộ đệm SSD.
- **Studio Smart Overlays (Nhạc đang nghe · Đánh giá Sao `★` · Đồng hồ):**
  - Tự động bắt bài nhạc đang phát trên Windows (Spotify, YouTube Music, Apple Music...) &amp; Linux (`playerctl`) để gắn thẻ `Đang nghe nhạc` lên Locket chỉ với 1 cú nhấp.
  - Tạo thẻ **Đánh giá 1–5 Sao (`★`)** và thẻ **Giờ hiện tại** chuẩn giao thức Locket.
- **Cắt đoạn &amp; Nén video vuông `1:1` ngay khi kéo thả + Tương thích iPhone 100%:**
  - Kéo thả video `&gt; 6 MB` vào khung Studio để chọn đoạn cắt (`10s / 15s / 30s`) và tự nén vuông `1:1` `&lt; 6 MB` (có pass kiểm soát chống tràn dung lượng).
  - Tự động chuyển mã video quay từ Webcam (`WebM` → `MP4 H.264/HEVC`) trước khi đăng để bạn bè dùng iPhone xem mượt không lỗi đen hình.
- **Smart Cache 2.1 cho cả Ảnh &amp; Video ngắn (`HTTP 206 Range`):** Lưu đệm cả video `.mp4`/`.webm` xuống ổ đĩa qua giao thức `kfmedia://`, xem lại và tua mượt `0ms` không tốn băng thông tải lại.
- **Thông báo chạy ngầm Đa tài khoản:** Tự động báo tin nhắn mới từ các tài khoản phụ đã lưu trong Vault mà không cần chuyển đổi tài khoản thủ công.
- **Widget ghim màn hình &amp; Bảo mật Local-First:** Ghim xuống nền Desktop (`HWND_BOTTOM`), mã hoá phiên bằng Windows DPAPI / Linux Keyring + AES-256-GCM, trích xuất Firebase API Key cục bộ (BYOK) và tự cập nhật từ GitHub Releases có đối chiếu `SHA-256` / `Ed25519`.

---

## Tải về &amp; Cài đặt

Tải bản cài đặt mới nhất tại **[GitHub Releases](https://github.com/tiendepzaivcll/LocketDesk/releases/latest)**:
- **Windows 10 / 11 (x64):** `LocketDesk_2.1.0_x64-setup.exe` (khuyên dùng) hoặc `.msi`
- **Ubuntu 22.04 / 24.04+ (x64):** `LocketDesk_2.1.0_amd64.deb` hoặc `.AppImage`

### Thiết lập lần đầu
1. Mở **LocketDesk** → chọn gói cài đặt Locket gốc (`.apk`, `.xapk`, `.apkm`, `.ipa`) hoặc dán chuỗi Firebase `AIza...` một lần duy nhất.
2. Đăng nhập bằng SĐT (OTP / mật khẩu) hoặc Email, sau đó bật **Desktop Widget**.

---

## Build từ mã nguồn

Yêu cầu [Bun](https://bun.sh) 1.2+, [Rust](https://rustup.rs) stable, và MSVC Build Tools (Windows) hoặc WebKitGTK/GTK3 (Ubuntu).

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

## Giấy phép &amp; Ghi nhận

- Phát triển &amp; duy trì bản **LocketDesk**: **Nguyễn Mạnh Tiến** ([@tiendepzaivcll](https://github.com/tiendepzaivcll)) theo giấy phép [MIT](./LICENSE).
- Dự án được phát triển dựa trên nền tảng mã nguồn mở MIT của Keepframe (`Lê Đức`) và danh mục preset tham khảo từ `locketlam` (xem [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)).
- **LocketDesk** là dự án mã nguồn mở độc lập, không chính thức và không liên kết với Locket Labs, Inc.
