import {
  Camera,
  Download,
  Keyboard,
  LayoutGrid,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  PictureInPicture2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocket } from "../lib/client-context.tsx";
import { formatRelativeTimeVi } from "../lib/media-utils.ts";
import { toggleDesktopWidget } from "../lib/runtime.ts";
import { useAppUpdater } from "../lib/updater-context.tsx";
import { getTetCountdownLabel } from "../lib/widget-helpers.ts";
import { AccountSwitcher } from "./AccountSwitcher.tsx";
import { KeepframeLogo } from "./KeepframeLogo.tsx";
import {
  TetBlossomCorner,
  TetButtonConfetti,
  TetHeaderPetals,
  TetLanternLights,
  TetLuckyEnvelope,
  TetSidebarPetals,
} from "./TetDecorations.tsx";
import { useToast } from "./ToastProvider.tsx";

export type AppTab = "feed" | "rollcall" | "studio" | "chat" | "friends" | "settings";

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  children: ReactNode;
}

export const NAV_ITEMS: { id: AppTab; label: string; icon: typeof LayoutGrid; shortcut: string }[] =
  [
    { id: "feed", label: "Bảng tin", icon: LayoutGrid, shortcut: "Alt+1" },
    { id: "rollcall", label: "Rollcall", icon: Sparkles, shortcut: "Alt+2" },
    { id: "studio", label: "Đăng Locket", icon: Camera, shortcut: "Alt+3" },
    { id: "chat", label: "Tin nhắn", icon: MessageCircle, shortcut: "Alt+4" },
    { id: "friends", label: "Bạn bè", icon: Users, shortcut: "Alt+5" },
    { id: "settings", label: "Cài đặt", icon: Settings, shortcut: "Alt+6" },
  ];

export function AppShell({
  activeTab,
  onSelectTab,
  onOpenCommandPalette,
  onOpenShortcuts,
  children,
}: AppShellProps) {
  const {
    friendRequests,
    unreadChatCount,
    lastSyncAt,
    feedLoading,
    settings,
    updateSettings,
    syncAll,
  } = useLocket();
  const { updateInfo, hasVisibleUpdate, setModalOpen } = useAppUpdater();
  const toast = useToast();

  const pendingCount = friendRequests.incoming.length;
  const collapsed = settings.sidebarCollapsed;
  const isTet = settings.appTheme === "tet";
  const tetSubtitle = isTet ? getTetCountdownLabel() : null;
  const [justSynced, setJustSynced] = useState(false);
  const syncBadgeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (syncBadgeTimerRef.current !== null) {
        window.clearTimeout(syncBadgeTimerRef.current);
      }
    };
  }, []);

  async function handleSyncClick() {
    await syncAll();
    setJustSynced(true);
    toast.success("Đã đồng bộ dữ liệu mới nhất", 2200);
    if (syncBadgeTimerRef.current !== null) {
      window.clearTimeout(syncBadgeTimerRef.current);
    }
    syncBadgeTimerRef.current = window.setTimeout(() => {
      setJustSynced(false);
      syncBadgeTimerRef.current = null;
    }, 2200);
  }

  return (
    <div className="flex h-screen w-full flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] md:flex-row">
      {/* Left Navigation Rail (Desktop — Collapsible Obsidian Darkroom Rail) */}
      <aside
        style={
          isTet
            ? { backgroundImage: "linear-gradient(180deg, #420B16 0%, #2B060E 100%)" }
            : undefined
        }
        className={`relative hidden shrink-0 flex-col justify-between border-r bg-[var(--bg-surface)] transition-[width,padding] duration-200 ease-out md:flex ${
          isTet
            ? "border-[rgba(255,209,102,0.24)] shadow-[4px_0_24px_rgba(14,2,5,0.42)]"
            : "border-[var(--border-hairline)]"
        } ${collapsed ? "w-[74px] px-2.5 py-3.5" : "w-60 p-4"}`}
      >
        {/* New Year 2027 Festive Petals & Warm Lantern Garland (strictly clipped inside rail) */}
        {isTet ? (
          <>
            <TetSidebarPetals />
            <TetLanternLights collapsed={collapsed} />
          </>
        ) : null}

        <div className={`relative z-10 space-y-5 ${isTet ? "pt-4" : ""}`}>
          {/* Brand + Collapse Toggle */}
          <div
            className={`flex items-center ${
              collapsed ? "flex-col gap-2.5" : "justify-between gap-2 px-1.5 pt-0.5"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="relative shrink-0">
                <KeepframeLogo className="h-9 w-9 drop-shadow-sm" />
                {isTet ? (
                  <TetLuckyEnvelope className="absolute -right-[6px] -top-[7px] h-[22px] w-[18px] rotate-[15deg]" />
                ) : null}
              </div>
              {!collapsed ? (
                <div className="min-w-0">
                  <div
                    className={`truncate font-display text-base font-bold tracking-tight ${
                      isTet ? "text-[var(--accent-amber)]" : ""
                    }`}
                  >
                    LocketDesk
                  </div>
                  <div
                    className={`truncate text-[11px] ${
                      isTet ? "font-medium text-[#F6DFA4]" : "text-[var(--text-muted)]"
                    }`}
                  >
                    {tetSubtitle ?? "Desktop v2.4.1"}
                  </div>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ sidebarCollapsed: !collapsed })}
              aria-label={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
              title={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] transition hover:border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-3.5 w-3.5" />
              ) : (
                <PanelLeftClose className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Nav items */}
          <nav className="space-y-1" aria-label="Điều hướng chính">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const badgeCount =
                item.id === "friends" ? pendingCount : item.id === "chat" ? unreadChatCount : 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  title={collapsed ? `${item.label} (${item.shortcut})` : item.shortcut}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex w-full items-center rounded-xl text-sm font-medium transition ${
                    collapsed ? "justify-center py-2.5" : "justify-between px-3 py-2.5"
                  } ${
                    active
                      ? isTet
                        ? "border border-[var(--border-amber)] bg-[linear-gradient(90deg,rgba(255,209,102,0.24)_0%,rgba(255,209,102,0.10)_100%)] text-[var(--accent-amber)] shadow-[0_0_16px_rgba(255,209,102,0.14),inset_0_1px_0_rgba(255,246,214,0.22)]"
                        : "border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed ? <span className="truncate">{item.label}</span> : null}
                  </span>
                  {badgeCount > 0 ? (
                    collapsed ? (
                      <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-amber)] px-1 text-[9px] font-bold text-[var(--accent-ink)] tabular-nums">
                        {badgeCount > 9 ? "9+" : badgeCount}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--accent-amber)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-ink)] tabular-nums">
                        {badgeCount > 99 ? "99+" : badgeCount}
                      </span>
                    )
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom quick actions & Multi-Account Switcher */}
        <div className="relative z-10 space-y-2.5 border-t border-[var(--border-hairline)] pt-3.5">
          <div className="relative">
            {isTet ? <TetButtonConfetti compact={collapsed} /> : null}
            <button
              type="button"
              onClick={() => void toggleDesktopWidget()}
              title="Bật hoặc ẩn Desktop Widget"
              className={`relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl border text-xs font-semibold transition hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)] ${
                isTet
                  ? "border-[rgba(255,209,102,0.44)] bg-[linear-gradient(180deg,rgba(255,209,102,0.18)_0%,rgba(255,209,102,0.07)_100%)] text-[#FFF3D1] shadow-[inset_0_1px_0_rgba(255,244,208,0.24),0_6px_16px_rgba(14,2,5,0.45)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
              } ${collapsed ? "p-2.5" : "px-3 py-2.5"}`}
            >
              {isTet ? <TetBlossomCorner compact /> : null}
              <PictureInPicture2 className="relative z-10 h-3.5 w-3.5 shrink-0" />
              {!collapsed ? <span className="relative z-10">Mở Desktop Widget</span> : null}
            </button>
          </div>

          <AccountSwitcher collapsed={collapsed} />
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Seamless Top Utility Strip */}
        <header
          className={`relative flex h-12 shrink-0 items-center justify-between gap-2 bg-[var(--bg-canvas)] px-4 md:px-5 ${
            isTet ? "border-b border-[var(--border-hairline)]" : ""
          }`}
        >
          {isTet ? <TetHeaderPetals /> : null}
          <div className="relative z-10 flex min-w-0 items-center gap-3">
            <span className="truncate font-display text-sm font-bold tracking-tight md:hidden">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </span>
            <span
              className={`hidden items-center gap-1.5 text-xs transition sm:inline-flex ${
                justSynced ? "font-medium text-[var(--accent-amber)]" : "text-[var(--text-muted)]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  feedLoading ? "animate-pulse bg-[var(--accent-amber)]" : "bg-[var(--success)]"
                }`}
              />
              <span className="tabular-nums">
                {feedLoading
                  ? "Đang đồng bộ..."
                  : justSynced
                    ? "Đã đồng bộ mới nhất"
                    : lastSyncAt
                      ? `Đồng bộ ${formatRelativeTimeVi(lastSyncAt)}`
                      : "Sẵn sàng"}
              </span>
            </span>
          </div>

          <div className="relative z-10 flex shrink-0 items-center gap-2">
            {/* Command Palette Trigger (Ctrl+K) */}
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Mở bảng lệnh nhanh (Ctrl+K)"
              title="Tìm bạn bè hoặc chạy lệnh nhanh (Ctrl+K)"
              className={`inline-flex items-center gap-2 rounded-xl border bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${
                isTet ? "border-[var(--border-strong)]" : "border-[var(--border-hairline)]"
              }`}
            >
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span className="hidden lg:inline">Tìm nhanh...</span>
              <kbd className="hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)] sm:inline">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={onOpenShortcuts}
              aria-label="Xem phím tắt bàn phím (?)"
              title="Phím tắt bàn phím (?)"
              className="hidden h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] sm:inline-flex"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>

            {hasVisibleUpdate && updateInfo ? (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs font-bold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>v{updateInfo.latestVersion}</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void handleSyncClick()}
              disabled={feedLoading}
              aria-label="Đồng bộ dữ liệu từ máy chủ Locket"
              title="Đồng bộ dữ liệu mới nhất từ máy chủ Locket (Bảng tin, Bạn bè, Widget)"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${feedLoading ? "animate-spin text-[var(--accent-amber)]" : ""}`}
              />
              <span className="hidden sm:inline">
                {feedLoading ? "Đang đồng bộ..." : "Đồng bộ"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void toggleDesktopWidget()}
              aria-label="Hiện hoặc ẩn Floating Widget"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-amber)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] md:hidden"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
              <span>Widget</span>
            </button>
          </div>
        </header>

        {/* Active View */}
        <main
          className={`min-h-0 flex-1 ${
            activeTab === "chat"
              ? "overflow-hidden pb-16 md:pb-0"
              : activeTab === "feed"
                ? "overflow-y-auto overflow-x-hidden pb-20 md:overflow-hidden md:pb-0"
                : "overflow-y-auto overflow-x-hidden pb-20 md:pb-0"
          }`}
        >
          {children}
        </main>
      </div>

      {/* Bottom Mobile / Compact Nav */}
      <nav
        aria-label="Điều hướng nhỏ"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border-hairline)] bg-[var(--bg-glass)] px-2 py-2 backdrop-blur-xl md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badgeCount =
            item.id === "friends" ? pendingCount : item.id === "chat" ? unreadChatCount : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-label={item.label}
              className={`relative flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium ${
                active ? "text-[var(--accent-amber)]" : "text-[var(--text-muted)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
              {badgeCount > 0 ? (
                <span className="absolute right-1 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-amber)] px-1 text-[9px] font-bold text-[var(--accent-ink)] tabular-nums">
                  {badgeCount > 9 ? "9+" : badgeCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
