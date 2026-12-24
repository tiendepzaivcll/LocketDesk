# Setting Up Your Firebase Client API Key (BYOK)

[English](#english) · [Tiếng Việt](#tiếng-việt)

---

<a id="english"></a>

## English

Keepframe is a clean-room open-source client and **does not bundle any third-party API keys** inside its source code or Windows installers. You configure the Firebase client API key once on first launch; Keepframe verifies it live against Locket's Firebase Identity Toolkit (`locket-4252a`) before saving.

### Method 1: Automatic Local Extraction (Recommended)

1. Obtain an **unmodified official** Locket package:
   - **Android:** `.apk`, `.xapk`, or `.apkm` from [APKMirror](https://www.apkmirror.com/) or [APKPure](https://apkpure.com/) (must keep its original Play Store signing certificate — re-signed/modded APKs fail Google's certificate restriction with HTTP `403`), **or**
   - **iOS:** `.ipa` or `GoogleService-Info.plist`.
2. Open **Keepframe** → click **"Trích xuất tự động từ file cài đặt"** and select the file.
3. Keepframe scans the archive **100% locally in Rust**, collects every `AIza...` candidate (plus the APK's SHA-1 signing certificate), verifies which key is authorized for `locket-4252a`, and persists the verified configuration to:
   ```text
   %APPDATA%\com.keepframe.desktop\config.json
   ```
4. Delete the downloaded package if desired and sign in with Phone (Password / OTP) or Email.

### Method 2: Manual Paste

1. Expand the manual input field on the Login screen (or open **Settings → Cấu hình kết nối**).
2. Paste your `AIza...` Firebase API key and click **"Kiểm tra & Lưu"**. Keepframe validates the key live before saving.

### Method 3: Environment Variable (Developers & CLI)

Copy `.env.example` to `.env` and set:

```dotenv
KEEPFRAME_FIREBASE_API_KEY=AIzaSy...
```

> **Note:** Never commit `.env` or `config.json` to any public repository.

---

<a id="tiếng-việt"></a>

## Tiếng Việt

Keepframe là ứng dụng mã nguồn mở clean-room nên **không nhúng sẵn API key bên thứ ba** trong mã nguồn hay bộ cài Windows. Bạn chỉ cần cấu hình 1 lần duy nhất; Keepframe tự xác thực trực tiếp với Firebase Auth của Locket (`locket-4252a`) trước khi lưu.

### Cách 1: Trích xuất tự động từ file cài đặt (Khuyên dùng)

1. Chuẩn bị **file cài đặt Locket gốc chưa chỉnh sửa**:
   - **Android:** `.apk`, `.xapk` hoặc `.apkm` tải từ [APKMirror](https://www.apkmirror.com/) hoặc [APKPure](https://apkpure.com/) *(lưu ý: file APK mod đã ký lại chữ ký khác sẽ bị Google chặn `403`)*, **hoặc**
   - **iOS:** `.ipa` hoặc `GoogleService-Info.plist`.
2. Mở **Keepframe** → bấm **"Trích xuất tự động từ file cài đặt"** và chọn file vừa tải.
3. Bộ quét thuần Rust đọc file **100% cục bộ**, thu thập toàn bộ mọi ứng viên khóa `AIza...` cùng chữ ký SHA-1 của gói, tự kiểm tra chính xác khóa hợp lệ cho dự án `locket-4252a` và lưu vào:
   ```text
   %APPDATA%\com.keepframe.desktop\config.json
   ```
4. Xoá file cài đặt vừa tải nếu muốn và đăng nhập bình thường bằng SĐT hoặc Email.

### Cách 2: Nhập thủ công

1. Dán chuỗi `AIza...` vào ô nhập trên màn hình Đăng nhập (hoặc **Cài đặt → Cấu hình kết nối**).
2. Bấm **"Kiểm tra & Lưu"** — Keepframe tự kiểm chứng trực tiếp trước khi lưu.

### Cách 3: Biến môi trường (Lập trình viên & CLI)

Sao chép `.env.example` thành `.env` và điền:

```dotenv
KEEPFRAME_FIREBASE_API_KEY=AIzaSy...
```

> **Lưu ý:** Không bao giờ commit `.env` hoặc `config.json` lên GitHub công khai.
