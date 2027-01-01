import { Check, ChevronUp, LogOut, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocket } from "../lib/client-context.tsx";
import { sanitizeTrustedMediaUrl } from "../lib/media-utils.ts";
import { TetBlossomCorner } from "./TetDecorations.tsx";

export function AccountSwitcher({ collapsed = false }: { collapsed?: boolean }) {
  const {
    uid,
    profile,
    savedAccounts,
    switchingAccount,
    switchAccount,
    removeAccount,
    setAddAccountOpen,
    settings,
    logout,
  } = useLocket();
  const isTet = settings.appTheme === "tet";
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const safeAvatar = sanitizeTrustedMediaUrl(profile?.profilePictureUrl);
  const displayName = profile?.displayName ?? "Keepframe User";
  const subLabel = profile?.username ? `@${profile.username}` : "Đã kết nối";
  const accountCount = Math.max(savedAccounts.length, uid ? 1 : 0);

  return (
    <div ref={containerRef} className="relative">
      {/* Popover opens upward above sidebar footer */}
      {open ? (
        <div
          role="menu"
          aria-label="Chuyển đổi tài khoản Keepframe"
          className={`locket-modal-in kf-floating absolute z-40 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-floating)] p-2 ${
            collapsed ? "bottom-0 left-[calc(100%+10px)] w-64" : "inset-x-0 bottom-[calc(100%+8px)]"
          }`}
        >
          {isTet ? <TetBlossomCorner compact /> : null}
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <span>Tài khoản ({accountCount})</span>
            {switchingAccount ? (
              <span className="text-[var(--accent-amber)] normal-case">Đang chuyển...</span>
            ) : null}
          </div>

          <div className="max-h-52 space-y-1 overflow-y-auto">
            {savedAccounts.map((acc) => {
              const active = acc.uid === uid;
              const accName =
                (active ? profile?.displayName : null) ||
                acc.displayName ||
                acc.username ||
                acc.email ||
                acc.phone ||
                acc.uid.slice(0, 10);
              const accSub =
                (active && profile?.username ? `@${profile.username}` : null) ||
                (acc.username ? `@${acc.username}` : null) ||
                acc.email ||
                acc.phone ||
                acc.uid.slice(0, 8);
              const accAvatar = sanitizeTrustedMediaUrl(
                active
                  ? (profile?.profilePictureUrl ?? acc.profilePictureUrl)
                  : acc.profilePictureUrl,
              );

              return (
                <div
                  key={acc.uid}
                  className={`group flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition ${
                    active
                      ? "border border-[var(--border-amber)] bg-[var(--accent-amber-soft)]/70"
                      : "border border-transparent hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <button
                    type="button"
                    disabled={switchingAccount || active}
                    onClick={() => {
                      setOpen(false);
                      void switchAccount(acc.uid);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
                  >
                    {accAvatar ? (
                      <img
                        src={accAvatar}
                        alt={accName}
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 shrink-0 rounded-full border border-[var(--border-hairline)] object-cover"
                      />
                    ) : (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[11px] font-bold text-[var(--accent-amber)]">
                        {accName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {accName}
                      </div>
                      <div className="truncate text-[10px] text-[var(--text-muted)]">{accSub}</div>
                    </div>
                    {active ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                    ) : null}
                  </button>

                  {!active ? (
                    <button
                      type="button"
                      disabled={switchingAccount}
                      onClick={() => void removeAccount(acc.uid)}
                      aria-label={`Gỡ tài khoản ${accName}`}
                      title="Gỡ khỏi danh sách đã lưu"
                      className="rounded-lg p-1 text-[var(--text-muted)] opacity-0 transition hover:bg-red-500/15 hover:text-[var(--danger)] group-hover:opacity-100 focus:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="mt-2 space-y-1 border-t border-[var(--border-hairline)] pt-2">
            <button
              type="button"
              disabled={switchingAccount}
              onClick={() => {
                setOpen(false);
                setAddAccountOpen(true);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber-soft)]/70"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm tài khoản mới</span>
            </button>
            <button
              type="button"
              disabled={switchingAccount}
              onClick={() => {
                setOpen(false);
                void logout();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--danger)] transition hover:bg-[var(--danger-soft)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất tài khoản này</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Trigger Card */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={collapsed ? `${displayName} (${subLabel})` : undefined}
        className={`flex w-full items-center rounded-xl border text-left transition ${
          collapsed ? "justify-center p-1.5" : "gap-2.5 px-2.5 py-2"
        } ${
          open
            ? "border-[var(--border-amber)] bg-[var(--bg-hover)]"
            : isTet
              ? "border-[var(--border-strong)] bg-[var(--bg-panel)]/90 hover:border-[var(--border-amber)] hover:bg-[var(--bg-elevated)]"
              : "border-transparent bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
        }`}
      >
        <span className="relative shrink-0">
          {safeAvatar ? (
            <img
              src={safeAvatar}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full border border-[var(--border-hairline)] object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-xs font-bold text-[var(--accent-amber)]">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          {collapsed && accountCount > 1 ? (
            <span className="absolute -bottom-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--bg-surface)] bg-[var(--accent-amber)] px-1 font-mono-code text-[9px] font-bold text-[var(--accent-ink)] tabular-nums">
              {accountCount}
            </span>
          ) : null}
        </span>
        {!collapsed ? (
          <>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {displayName}
              </div>
              <div className="truncate text-[11px] text-[var(--text-muted)]">{subLabel}</div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {accountCount > 1 ? (
                <span className="rounded-full border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-1.5 py-0.5 font-mono-code text-[10px] font-bold text-[var(--accent-amber)] tabular-nums">
                  {accountCount}
                </span>
              ) : null}
              <ChevronUp
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                  open ? "rotate-180 text-[var(--accent-amber)]" : ""
                }`}
              />
            </div>
          </>
        ) : null}
      </button>
    </div>
  );
}
