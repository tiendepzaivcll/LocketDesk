import {
  Camera,
  CornerDownLeft,
  Download,
  Keyboard,
  LayoutGrid,
  MessageCircle,
  Palette,
  PictureInPicture2,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type AppThemePreset, useLocket } from "../lib/client-context.tsx";
import { sanitizeTrustedMediaUrl } from "../lib/media-utils.ts";
import { toggleDesktopWidget } from "../lib/runtime.ts";
import { useAppUpdater } from "../lib/updater-context.tsx";
import type { AppTab } from "./AppShell.tsx";
import { NoelCardSnowDrift, NoelCornerFrost, NoelSnowflakeMark } from "./NoelDecorations.tsx";
import { TetBlossomCorner, TetBlossomMark, TetCardConfetti } from "./TetDecorations.tsx";
import { useToast } from "./ToastProvider.tsx";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectTab: (tab: AppTab) => void;
  onOpenFeedForFriend: (friendUid: string) => void;
  onOpenChatWithFriend: (peerUid: string) => void;
  onOpenShortcuts: () => void;
}

interface CommandEntry {
  id: string;
  group: "Điều hướng" | "Hành động nhanh" | "Tài khoản" | "Bạn bè";
  title: string;
  subtitle?: string;
  keywords: string;
  shortcut?: string;
  icon: ReactNode;
  run: () => void;
}

const THEME_LABELS: Record<AppThemePreset, string> = {
  obsidian: "Obsidian (Đen chuẩn)",
  graphite: "Graphite Warm (Xám than ấm)",
  midnight: "Midnight Amber (Đen OLED)",
  noel: "Noel Ấm Áp (Đêm đông & Tuyết)",
  tet: "Tết Xuân 2027 (Đỏ & Vàng)",
};

export function CommandPalette({
  open,
  onClose,
  onSelectTab,
  onOpenFeedForFriend,
  onOpenChatWithFriend,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const {
    uid,
    friends,
    savedAccounts,
    settings,
    updateSettings,
    switchAccount,
    setAddAccountOpen,
    syncAll,
  } = useLocket();
  const { checkNow, setModalOpen } = useAppUpdater();
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  const entries = useMemo<CommandEntry[]>(() => {
    const items: CommandEntry[] = [
      {
        id: "nav-feed",
        group: "Điều hướng",
        title: "Bảng tin",
        subtitle: "Xem khoảnh khắc từ bạn bè",
        keywords: "bang tin feed gallery anh video",
        shortcut: "Alt+1",
        icon: <LayoutGrid className="h-4 w-4" />,
        run: () => onSelectTab("feed"),
      },
      {
        id: "nav-rollcall",
        group: "Điều hướng",
        title: "Rollcall",
        subtitle: "Tổng kết khoảnh khắc hàng tuần",
        keywords: "rollcall recap tuan weekly",
        shortcut: "Alt+2",
        icon: <Sparkles className="h-4 w-4" />,
        run: () => onSelectTab("rollcall"),
      },
      {
        id: "nav-studio",
        group: "Điều hướng",
        title: "Đăng Locket mới",
        subtitle: "Chụp ảnh webcam hoặc tải ảnh/video",
        keywords: "studio dang locket camera upload anh video",
        shortcut: "Alt+3",
        icon: <Camera className="h-4 w-4" />,
        run: () => onSelectTab("studio"),
      },
      {
        id: "nav-chat",
        group: "Điều hướng",
        title: "Tin nhắn",
        subtitle: "Trò chuyện trực tiếp thời gian thực",
        keywords: "tin nhan chat message dm",
        shortcut: "Alt+4",
        icon: <MessageCircle className="h-4 w-4" />,
        run: () => onSelectTab("chat"),
      },
      {
        id: "nav-friends",
        group: "Điều hướng",
        title: "Bạn bè",
        subtitle: `${friends.length} người bạn kết nối`,
        keywords: "ban be friends loi moi invite qr",
        shortcut: "Alt+5",
        icon: <Users className="h-4 w-4" />,
        run: () => onSelectTab("friends"),
      },
      {
        id: "nav-settings",
        group: "Điều hướng",
        title: "Cài đặt",
        subtitle: "Giao diện, Widget 2.0, Smart Cache & Tài khoản",
        keywords: "cai dat settings cache widget theme",
        shortcut: "Alt+6",
        icon: <Settings className="h-4 w-4" />,
        run: () => onSelectTab("settings"),
      },
      {
        id: "act-widget",
        group: "Hành động nhanh",
        title: "Bật / Ẩn Desktop Widget",
        subtitle: "Hiển thị khung ảnh nổi trên màn hình desktop",
        keywords: "widget desktop pin noi",
        icon: <PictureInPicture2 className="h-4 w-4 text-[var(--accent-amber)]" />,
        run: () => void toggleDesktopWidget(),
      },
      {
        id: "act-sync",
        group: "Hành động nhanh",
        title: "Đồng bộ dữ liệu ngay",
        subtitle: "Làm mới bảng tin, bạn bè và tin nhắn",
        keywords: "dong bo sync refresh tai lai",
        icon: <RefreshCw className="h-4 w-4" />,
        run: () => {
          void syncAll().then(() => toast.success("Đã đồng bộ dữ liệu mới nhất!"));
        },
      },
      {
        id: "act-theme-cycle",
        group: "Hành động nhanh",
        title: "Đổi sắc thái giao diện tối",
        subtitle: `Đang dùng: ${THEME_LABELS[settings.appTheme]}`,
        keywords:
          "theme giao dien mau obsidian graphite midnight noel giang sinh christmas tet xuan têt lunar new year mau mung thang nam moi",
        icon: <Palette className="h-4 w-4" />,
        run: () => {
          const order: AppThemePreset[] = ["obsidian", "graphite", "midnight", "noel", "tet"];
          const next = order[(order.indexOf(settings.appTheme) + 1) % order.length] ?? "obsidian";
          updateSettings({ appTheme: next });
          toast.info(`Đã chuyển sang giao diện ${THEME_LABELS[next]}`);
        },
      },
      {
        id: "act-update",
        group: "Hành động nhanh",
        title: "Kiểm tra cập nhật Keepframe",
        subtitle: "Tải và xác thực SHA-256 tự động",
        keywords: "cap nhat update version",
        icon: <Download className="h-4 w-4" />,
        run: () => {
          setModalOpen(true);
          void checkNow(true);
        },
      },
      {
        id: "act-add-account",
        group: "Hành động nhanh",
        title: "Thêm tài khoản Locket mới",
        subtitle: "Lưu vào kho tài khoản mã hóa để chuyển đổi nhanh",
        keywords: "them tai khoan add account multi",
        icon: <UserPlus className="h-4 w-4" />,
        run: () => setAddAccountOpen(true),
      },
      {
        id: "act-shortcuts",
        group: "Hành động nhanh",
        title: "Xem bảng phím tắt",
        subtitle: "Tất cả phím tắt điều hướng và xem ảnh",
        keywords: "phim tat shortcut keyboard ?",
        shortcut: "?",
        icon: <Keyboard className="h-4 w-4" />,
        run: () => onOpenShortcuts(),
      },
    ];

    for (const acc of savedAccounts) {
      if (acc.uid === uid) continue;
      const accLabel = acc.displayName || acc.username || acc.email || acc.uid.slice(0, 8);
      const safeAvatar = sanitizeTrustedMediaUrl(acc.profilePictureUrl);
      items.push({
        id: `acc-${acc.uid}`,
        group: "Tài khoản",
        title: `Chuyển sang ${accLabel}`,
        subtitle: acc.username ? `@${acc.username}` : acc.email || acc.uid.slice(0, 10),
        keywords: `chuyen tai khoan switch ${accLabel} ${acc.username ?? ""} ${acc.email ?? ""}`,
        icon: safeAvatar ? (
          <img
            src={safeAvatar}
            alt=""
            className="h-5 w-5 rounded-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-[10px] font-bold text-[var(--accent-amber)]">
            {accLabel.slice(0, 1).toUpperCase()}
          </span>
        ),
        run: () => {
          void switchAccount(acc.uid).then(() => toast.success(`Đã chuyển sang ${accLabel}`));
        },
      });
    }

    for (const f of friends) {
      const name = f.profile?.displayName ?? f.uid.slice(0, 8);
      const handle = f.profile?.username ? `@${f.profile.username}` : "";
      const safeAvatar = sanitizeTrustedMediaUrl(f.profile?.profilePictureUrl);
      const avatarNode = safeAvatar ? (
        <img
          src={safeAvatar}
          alt=""
          className="h-5 w-5 rounded-full object-cover"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[10px] font-bold text-[var(--text-secondary)]">
          {name.slice(0, 1).toUpperCase()}
        </span>
      );

      items.push({
        id: `friend-feed-${f.uid}`,
        group: "Bạn bè",
        title: name,
        subtitle: handle ? `${handle} · Xem khoảnh khắc` : "Xem khoảnh khắc trong Bảng tin",
        keywords: `${name} ${handle} feed anh khoanh khac`,
        icon: avatarNode,
        run: () => onOpenFeedForFriend(f.uid),
      });

      items.push({
        id: `friend-chat-${f.uid}`,
        group: "Bạn bè",
        title: `Nhắn tin cho ${name}`,
        subtitle: handle || "Mở cuộc trò chuyện trực tiếp",
        keywords: `nhan tin chat ${name} ${handle}`,
        icon: <MessageCircle className="h-4 w-4 text-[var(--accent-amber)]" />,
        run: () => onOpenChatWithFriend(f.uid),
      });
    }

    return items;
  }, [
    friends,
    savedAccounts,
    uid,
    settings.appTheme,
    updateSettings,
    switchAccount,
    setAddAccountOpen,
    syncAll,
    checkNow,
    setModalOpen,
    onSelectTab,
    onOpenFeedForFriend,
    onOpenChatWithFriend,
    onOpenShortcuts,
    toast,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show navigation, quick actions, accounts, and first 8 friends by default
      const nonFriend = entries.filter((e) => e.group !== "Bạn bè");
      const firstFriends = entries
        .filter((e) => e.group === "Bạn bè" && e.id.startsWith("friend-feed-"))
        .slice(0, 8);
      return [...nonFriend, ...firstFriends];
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return entries
      .filter((e) => {
        const hay = `${e.title} ${e.subtitle ?? ""} ${e.keywords}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 28);
  }, [entries, query]);

  const safeActiveIdx = filtered.length > 0 ? Math.min(activeIdx, filtered.length - 1) : 0;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === "Enter") {
        const chosen = filtered[safeActiveIdx];
        if (chosen) {
          e.preventDefault();
          onClose();
          chosen.run();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, safeActiveIdx, onClose]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${safeActiveIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [safeActiveIdx]);

  if (!open) return null;

  const groups: CommandEntry["group"][] = ["Điều hướng", "Hành động nhanh", "Tài khoản", "Bạn bè"];
  let runningIdx = -1;
  const isNoel = settings.appTheme === "noel";
  const isTet = settings.appTheme === "tet";

  return (
    <dialog
      open
      aria-label="Bảng lệnh nhanh Keepframe"
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-start justify-center border-0 bg-transparent px-4 pt-[11vh]"
    >
      <button
        type="button"
        aria-label="Đóng bảng lệnh nhanh"
        onClick={onClose}
        className="fixed inset-0 bg-black/72 backdrop-blur-sm"
      />
      <div className="locket-modal-in relative z-10 w-full max-w-xl">
        {isNoel ? (
          <NoelCardSnowDrift insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.92} />
        ) : null}
        {isTet ? (
          <TetCardConfetti insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.92} />
        ) : null}
        <div className="kf-floating relative flex w-full flex-col overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-floating)] text-[var(--text-primary)]">
          {isNoel ? <NoelCornerFrost /> : null}
          {isTet ? <TetBlossomCorner /> : null}
          {/* Search Input */}
          <div className="relative z-10 flex items-center gap-3 border-b border-[var(--border-hairline)] px-4 py-3.5">
            <Search className="h-4 w-4 shrink-0 text-[var(--accent-amber)]" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              placeholder="Tìm bạn bè, mở tab, chuyển tài khoản hoặc chạy lệnh nhanh..."
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:outline-none focus-visible:outline-none"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Xóa từ khóa"
                className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-white/10 hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <kbd className="hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)] sm:inline">
              Esc
            </kbd>
          </div>

          {/* Result List */}
          <div ref={listRef} className="max-h-[54vh] overflow-y-auto p-2">
            {filtered.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                Không tìm thấy kết quả phù hợp với “{query}”.
              </div>
            ) : (
              groups.map((grp) => {
                const bucket = filtered.filter((e) => e.group === grp);
                if (bucket.length === 0) return null;
                return (
                  <div key={grp} className="mb-2 last:mb-0">
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                      {grp}
                    </div>
                    <div className="space-y-0.5">
                      {bucket.map((entry) => {
                        runningIdx += 1;
                        const idx = runningIdx;
                        const active = idx === safeActiveIdx;
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            data-cmd-idx={idx}
                            onMouseEnter={() => setActiveIdx(idx)}
                            onClick={() => {
                              onClose();
                              entry.run();
                            }}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                              active
                                ? "bg-[var(--accent-amber-soft)] text-[var(--text-primary)] ring-1 ring-[var(--border-amber)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-3">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--text-primary)]">
                                {entry.icon}
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                                  {entry.title}
                                </span>
                                {entry.subtitle ? (
                                  <span className="block truncate text-[11px] text-[var(--text-muted)]">
                                    {entry.subtitle}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {entry.shortcut ? (
                                <kbd className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]">
                                  {entry.shortcut}
                                </kbd>
                              ) : active ? (
                                <CornerDownLeft className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Hints */}
          <div className="relative z-10 flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-4 py-2 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              {isNoel ? <NoelSnowflakeMark className="h-3 w-3 text-[#cfe4fc]/70" /> : null}
              {isTet ? <TetBlossomMark className="h-3 w-3 text-[#ffe9b3]/80" /> : null}
              <span>↑ / ↓ di chuyển · Enter chọn</span>
            </span>
            <span className="font-mono-code">Ctrl + K</span>
          </div>
        </div>
      </div>
    </dialog>
  );
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: { title: string; rows: { keys: string; label: string }[] }[] = [
  {
    title: "Điều hướng toàn ứng dụng",
    rows: [
      { keys: "Ctrl + K", label: "Mở bảng lệnh nhanh & tìm bạn bè" },
      { keys: "Alt + 1 … 6", label: "Chuyển nhanh giữa 6 màn hình chính" },
      { keys: "?", label: "Hiện bảng phím tắt" },
      { keys: "Esc", label: "Đóng hộp thoại / Lightbox đang mở" },
    ],
  },
  {
    title: "Bảng tin & Lightbox",
    rows: [
      { keys: "← / →", label: "Chuyển sang khoảnh khắc trước / sau" },
      { keys: "Space", label: "Phát hoặc tạm dừng video" },
      { keys: "M", label: "Bật / tắt âm thanh video" },
      { keys: "1 … 5", label: "Thả cảm xúc nhanh vào khoảnh khắc" },
      { keys: "S", label: "Lưu ảnh hoặc video về máy" },
    ],
  },
  {
    title: "Đăng Locket & Widget",
    rows: [
      { keys: "Ctrl + Enter", label: "Đăng khoảnh khắc ngay từ Studio" },
      { keys: "R (trên Widget)", label: "Mở nhanh ô trả lời trên Desktop Widget" },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const { settings } = useLocket();
  const isNoel = settings.appTheme === "noel";
  const isTet = settings.appTheme === "tet";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <dialog
      open
      aria-label="Phím tắt Keepframe"
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-transparent p-4"
    >
      <button
        type="button"
        aria-label="Đóng bảng phím tắt"
        onClick={onClose}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />
      <div className="locket-modal-in relative z-10 w-full max-w-lg">
        {isNoel ? (
          <NoelCardSnowDrift insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.9} />
        ) : null}
        {isTet ? (
          <TetCardConfetti insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.9} />
        ) : null}
        <div className="kf-floating relative w-full overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-floating)] p-6 text-[var(--text-primary)]">
          {isNoel ? <NoelCornerFrost /> : null}
          {isTet ? <TetBlossomCorner /> : null}
          <div className="relative z-10 mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                <Keyboard className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold">Phím tắt bàn phím</h2>
                <p className="text-xs text-[var(--text-muted)]">Thao tác nhanh trên desktop</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative z-10 space-y-4">
            {SHORTCUT_GROUPS.map((grp) => (
              <div key={grp.title} className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  {grp.title}
                </div>
                <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)]">
                  {grp.rows.map((row) => (
                    <div
                      key={row.keys}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <span className="text-[var(--text-secondary)]">{row.label}</span>
                      <kbd className="shrink-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono-code text-[11px] font-medium text-[var(--text-primary)]">
                        {row.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
