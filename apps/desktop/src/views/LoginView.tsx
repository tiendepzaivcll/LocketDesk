import {
  CheckCircle2,
  FileArchive,
  KeyRound,
  Mail,
  Phone,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { KeepframeLogo } from "../components/KeepframeLogo.tsx";
import {
  TetBlossomCorner,
  TetCardConfetti,
  TetFiligreeCorners,
  TetLuckyEnvelope,
} from "../components/TetDecorations.tsx";
import { useLocket } from "../lib/client-context.tsx";
import { pickAndExtractFirebaseKeyFromApk } from "../lib/runtime.ts";

type LoginMode = "phone_password" | "phone_otp" | "email";

interface LoginViewProps {
  variant?: "initial" | "add-account";
  onCancel?: () => void;
  onSuccess?: () => void;
}

export function LoginView({ variant = "initial", onCancel, onSuccess }: LoginViewProps = {}) {
  const { client, hasApiKey, apiKeyMasked, configureApiKey, refreshSessionAndBootstrap, settings } =
    useLocket();
  const isAddAccount = variant === "add-account";
  const isTet = settings.appTheme === "tet";

  const [mode, setMode] = useState<LoginMode>("phone_password");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // First-run / BYOK API key setup state
  const [setupOpen, setSetupOpen] = useState(false);
  const [manualApiKey, setManualApiKey] = useState("");
  const [extractingApk, setExtractingApk] = useState(false);
  const [savingKey, setSavingKey] = useState(false);

  const showSetupPanel = !hasApiKey || setupOpen;

  async function handleExtractFromApk() {
    setError(null);
    setInfo(null);
    setExtractingApk(true);
    try {
      const extracted = await pickAndExtractFirebaseKeyFromApk();
      if (!extracted) return;
      await configureApiKey(extracted, true);
      setSetupOpen(false);
      setInfo("Đã trích xuất và xác thực Firebase API Key thành công.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExtractingApk(false);
    }
  }

  async function handleSaveManualKey() {
    if (!manualApiKey.trim()) return;
    setError(null);
    setInfo(null);
    setSavingKey(true);
    try {
      await configureApiKey(manualApiKey.trim(), false);
      setManualApiKey("");
      setSetupOpen(false);
      setInfo("Đã xác thực và lưu Firebase API Key thành công.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!client) return;
    if (!hasApiKey) {
      setError("Vui lòng thiết lập Firebase API Key ở khung phía trên trước khi đăng nhập.");
      return;
    }
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === "email") {
        await client.auth.login(identifier, password);
        await refreshSessionAndBootstrap(true, true);
        onSuccess?.();
      } else if (mode === "phone_password") {
        await client.auth.loginWithPhonePassword(identifier, password);
        await refreshSessionAndBootstrap(true, true);
        onSuccess?.();
      } else {
        if (!otpSent) {
          const sendRes = await client.auth.sendPhoneVerificationCode(identifier, {
            operation: "sign_in",
            usePasswordIfAvailable: false,
          });
          if (sendRes.method === "password") {
            setMode("phone_password");
            setInfo("Tài khoản này sử dụng mật khẩu SĐT. Vui lòng nhập mật khẩu để đăng nhập.");
          } else {
            setOtpSent(true);
            setInfo("Đã gửi mã xác minh SMS OTP. Vui lòng kiểm tra điện thoại.");
          }
        } else {
          await client.auth.verifyPhoneCodeAndLogin(identifier, otpCode);
          await refreshSessionAndBootstrap(true, true);
          onSuccess?.();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const cardContent = (
    <div className="relative w-full max-w-md">
      {isTet ? <TetCardConfetti insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.92} /> : null}
      <div className="kf-floating relative w-full overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-floating)] p-7">
        {isTet ? (
          <>
            <TetFiligreeCorners />
            <TetBlossomCorner />
          </>
        ) : null}
        {/* Brand Header */}
        <div className="relative z-10 mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="relative shrink-0">
              <KeepframeLogo className="h-12 w-12 drop-shadow-md" />
              {isTet ? (
                <TetLuckyEnvelope className="absolute -right-[7px] -top-[8px] h-[28px] w-[23px] rotate-[15deg]" />
              ) : null}
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)]">
                {isAddAccount ? "Thêm tài khoản" : "LocketDesk"}
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {isAddAccount
                  ? "Đăng nhập thêm tài khoản Locket để chuyển đổi nhanh"
                  : isTet
                    ? "Chúc Mừng Năm Mới 2027 🧧 · Locket Desktop"
                    : "Desktop client tương thích Locket Camera"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {hasApiKey && !isAddAccount ? (
              <button
                type="button"
                onClick={() => setSetupOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition hover:border-[var(--border-amber)] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>API Key</span>
              </button>
            ) : null}
            {isAddAccount && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                Đóng
              </button>
            ) : null}
          </div>
        </div>

        {/* BYOK / 1-Click APK Key Setup Panel */}
        {hasApiKey && !setupOpen ? (
          <div className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-[var(--success-soft)] px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[var(--success)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate font-medium">
                Sẵn sàng kết nối · <span className="font-mono-code">{apiKeyMasked}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className="shrink-0 text-[11px] font-semibold text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
            >
              Đổi
            </button>
          </div>
        ) : showSetupPanel ? (
          <div className="mb-5 space-y-3 rounded-2xl border border-[var(--border-amber)] bg-[var(--bg-canvas)]/85 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-xs font-bold text-[var(--accent-amber)]">
                  Cấu hình kết nối (BYOK)
                </h2>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  Dán Firebase API Key hoặc chọn gói cài đặt Locket gốc (.apk, .xapk, .ipa, .plist)
                  để trích xuất &amp; xác thực cục bộ. Thiết lập một lần duy nhất.
                </p>
              </div>
              {hasApiKey ? (
                <button
                  type="button"
                  onClick={() => setSetupOpen(false)}
                  className="shrink-0 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Đóng
                </button>
              ) : null}
            </div>

            <button
              type="button"
              disabled={extractingApk || savingKey}
              onClick={() => void handleExtractFromApk()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-3.5 py-2.5 text-xs font-bold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <FileArchive className="h-4 w-4" />
              <span>
                {extractingApk
                  ? "Đang quét & xác thực khóa..."
                  : "Trích xuất tự động từ file cài đặt"}
              </span>
            </button>

            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <div className="h-px flex-1 bg-[var(--border-hairline)]" />
              <span>hoặc nhập thủ công</span>
              <div className="h-px flex-1 bg-[var(--border-hairline)]" />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={manualApiKey}
                onChange={(e) => setManualApiKey(e.target.value)}
                placeholder="AIzaSy..."
                aria-label="Nhập Firebase Client API Key"
                className="font-mono-code min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
              />
              <button
                type="button"
                disabled={!manualApiKey.trim() || savingKey || extractingApk}
                onClick={() => void handleSaveManualKey()}
                className="shrink-0 rounded-xl bg-[var(--accent-amber)] px-3.5 py-2 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
              >
                {savingKey ? "Đang kiểm tra..." : "Kiểm tra & Lưu"}
              </button>
            </div>
          </div>
        ) : null}

        {/* Mode Switcher */}
        <div className="mb-5 grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("phone_password");
              setOtpSent(false);
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === "phone_password"
                ? "border border-[var(--border-amber)] bg-[var(--bg-elevated)] text-[var(--accent-amber)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Phone className="h-3.5 w-3.5" />
            <span>SĐT + MK</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("phone_otp");
              setOtpSent(false);
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === "phone_otp"
                ? "border border-[var(--border-amber)] bg-[var(--bg-elevated)] text-[var(--accent-amber)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>SĐT + OTP</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("email");
              setOtpSent(false);
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === "email"
                ? "border border-[var(--border-amber)] bg-[var(--bg-elevated)] text-[var(--accent-amber)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            <span>Email</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="login-identifier"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {mode === "email" ? "Email tài khoản" : "Số điện thoại (tự chuẩn hóa +84)"}
            </label>
            <input
              id="login-identifier"
              type={mode === "email" ? "email" : "tel"}
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={mode === "email" ? "ban@example.com" : "0912345678 hoặc +84912345678"}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
            />
          </div>

          {mode !== "phone_otp" ? (
            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Mật khẩu
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu tài khoản"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
              />
            </div>
          ) : otpSent ? (
            <div>
              <label
                htmlFor="login-otp"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Mã xác minh SMS OTP
              </label>
              <input
                id="login-otp"
                type="text"
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Nhập mã 6 số"
                className="font-mono-code w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm tracking-widest text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
              />
            </div>
          ) : null}

          {info ? (
            <div className="rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-3.5 py-2.5 text-xs text-[var(--accent-amber)]">
              {info}
            </div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={loading || !hasApiKey}
            className="w-full rounded-xl bg-[var(--accent-amber)] py-2.5 text-sm font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
          >
            {loading
              ? "Đang xử lý..."
              : !hasApiKey
                ? "Cần thiết lập API Key trước"
                : mode === "phone_otp" && !otpSent
                  ? "Gửi mã SMS OTP"
                  : "Đăng nhập"}
          </button>
        </form>

        <div className="relative z-10 mt-5 flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-3 py-2.5 text-[11px] text-[var(--text-muted)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--success)]" />
          <span>
            {isAddAccount
              ? "Tài khoản cũ vẫn được giữ an toàn và mã hóa riêng biệt (DPAPI / Keyring)."
              : "Kết nối trực tiếp từ máy bạn tới Firebase & API — 100% cục bộ, không qua máy chủ trung gian."}
          </span>
        </div>
      </div>
    </div>
  );

  if (isAddAccount) {
    return cardContent;
  }

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[var(--bg-canvas)] p-4">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${
          isTet
            ? "bg-[radial-gradient(ellipse_at_top,rgba(255,209,102,0.16),rgba(142,18,34,0.24)_45%,transparent_72%)]"
            : "bg-[radial-gradient(ellipse_at_top,rgba(255,184,0,0.08),transparent_58%)]"
        }`}
      />
      <div className="relative z-10 w-full max-w-md">{cardContent}</div>
    </div>
  );
}
