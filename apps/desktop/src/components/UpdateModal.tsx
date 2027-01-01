import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useLocket } from "../lib/client-context.tsx";
import { useAppUpdater } from "../lib/updater-context.tsx";
import { TetBlossomCorner } from "./TetDecorations.tsx";

function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal() {
  const {
    updateInfo,
    checking,
    applying,
    progress,
    applyResult,
    error,
    modalOpen,
    setModalOpen,
    checkNow,
    applyNow,
    skipCurrentUpdate,
    openUpdatesFolder,
  } = useAppUpdater();
  const { settings } = useLocket();
  const isTet = settings.appTheme === "tet";
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !applying) {
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, applying, setModalOpen]);

  if (!modalOpen) return null;

  async function handleCopyCmd(cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <dialog
      open
      aria-label="Cập nhật LocketDesk"
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-transparent p-4"
    >
      <button
        type="button"
        aria-label="Đóng cửa sổ cập nhật"
        onClick={() => {
          if (!applying) setModalOpen(false);
        }}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />

      <div className="locket-modal-in kf-floating relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-panel)]">
        {isTet ? <TetBlossomCorner compact /> : null}
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Cập nhật LocketDesk
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Kiểm tra trực tiếp từ GitHub Releases &amp; xác thực SHA-256 / Ed25519
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={applying}
            onClick={() => setModalOpen(false)}
            aria-label="Đóng"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-5 text-xs">
          {checking ? (
            <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-[var(--text-secondary)]">
              <RefreshCw className="h-4 w-4 animate-spin text-[var(--accent-amber)]" />
              <span>Đang kiểm tra bản phát hành mới nhất từ GitHub...</span>
            </div>
          ) : updateInfo ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Phiên bản
                  </div>
                  <div className="font-mono-code text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    v{updateInfo.currentVersion}
                    {updateInfo.hasUpdate ? (
                      <span className="text-[var(--accent-amber)]">
                        {" "}
                        → v{updateInfo.latestVersion}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    updateInfo.hasUpdate
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                      : "border-emerald-500/30 bg-[var(--success-soft)] text-[var(--success)]"
                  }`}
                >
                  {updateInfo.hasUpdate ? (
                    <>
                      <Download className="h-3 w-3" />
                      <span>Có bản cập nhật mới</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Đã là bản mới nhất</span>
                    </>
                  )}
                </span>
              </div>

              {updateInfo.assetName ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-3.5 py-2 text-[11px] text-[var(--text-secondary)]">
                  <span className="font-mono-code truncate">{updateInfo.assetName}</span>
                  <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                    {updateInfo.assetSizeBytes ? formatBytesMb(updateInfo.assetSizeBytes) : ""} ·{" "}
                    {updateInfo.installChannel}
                  </span>
                </div>
              ) : null}

              {updateInfo.hasUpdate && updateInfo.releaseNotes ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Ghi chú phát hành
                  </div>
                  <div className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {updateInfo.releaseNotes.slice(0, 2000)}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {applying && progress ? (
            <div className="space-y-2 rounded-2xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)]/60 p-3.5">
              <div className="flex items-center justify-between gap-2 font-semibold text-[var(--accent-amber)]">
                <span className="truncate">{progress.detail}</span>
                <span className="font-mono-code shrink-0 tabular-nums">{progress.percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-input)]">
                <div
                  className="h-full rounded-full bg-[var(--accent-amber)] transition-all duration-200"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
              {progress.totalBytes > 0 ? (
                <div className="font-mono-code text-[11px] text-[var(--text-secondary)] tabular-nums">
                  {formatBytesMb(progress.downloadedBytes)} / {formatBytesMb(progress.totalBytes)}
                </div>
              ) : null}
            </div>
          ) : null}

          {applyResult ? (
            <div className="space-y-2.5 rounded-2xl border border-emerald-500/35 bg-[var(--success-soft)] p-3.5 text-[var(--text-primary)]">
              <div className="flex items-start gap-2 font-semibold text-[var(--success)]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{applyResult.message}</span>
              </div>
              <div className="font-mono-code break-all text-[11px] text-[var(--text-secondary)]">
                SHA-256: {applyResult.verifiedSha256}
              </div>

              {applyResult.manualCommand ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2">
                    <code className="font-mono-code min-w-0 flex-1 overflow-x-auto text-[11px] text-[var(--accent-amber)]">
                      {applyResult.manualCommand}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyCmd(applyResult.manualCommand ?? "")}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-amber)]"
                    >
                      {copiedCmd ? (
                        <Check className="h-3 w-3 text-[var(--success)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedCmd ? "Đã chép" : "Chép lệnh"}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openUpdatesFolder()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-amber)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    <span>Mở thư mục chứa file .deb</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
              {error}
            </div>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-5 py-3.5">
          <div className="flex items-center gap-2">
            {updateInfo?.hasUpdate && !applying && !applyResult ? (
              <button
                type="button"
                onClick={skipCurrentUpdate}
                className="rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
              >
                Bỏ qua bản này
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checking || applying}
              onClick={() => void checkNow(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
              <span>Kiểm tra lại</span>
            </button>

            {updateInfo?.hasUpdate && updateInfo.assetName && !applyResult ? (
              <button
                type="button"
                disabled={applying}
                onClick={() => void applyNow()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-amber)] px-4 py-2 text-xs font-bold text-[var(--accent-ink)] shadow-[0_6px_18px_rgba(255,184,0,0.22)] transition hover:bg-[var(--accent-amber-hover)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {applying
                    ? "Đang tải & xác thực..."
                    : updateInfo.canAutoInstall
                      ? "Tải & Cài đặt ngay"
                      : "Tải gói .deb (SHA-256)"}
                </span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </dialog>
  );
}
