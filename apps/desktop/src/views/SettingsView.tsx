import {
  Bell,
  Camera,
  Check,
  Columns2,
  Copy,
  Download,
  EyeOff,
  FileArchive,
  Flame,
  HardDrive,
  Info,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  Monitor,
  Palette,
  PictureInPicture2,
  Power,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  User,
  UserPlus,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  TetBlossomCorner,
  TetCardConfetti,
  TetFiligreeCorners,
  TetLuckyEnvelope,
} from "../components/TetDecorations.tsx";
import { useToast } from "../components/ToastProvider.tsx";
import {
  MAX_CACHED_MOMENTS_PER_USER,
  type OfflineCacheStats,
  getOfflineCacheStats,
} from "../lib/cache-db.ts";
import {
  type AppThemePreset,
  type WidgetFrameTheme,
  type WidgetIdleOpacity,
  type WidgetPinMode,
  useLocket,
} from "../lib/client-context.tsx";
import { clearSmartMediaCache, warmMediaCacheForUrls } from "../lib/media-cache.ts";
import { convertImageBlobToSquareWebp, sanitizeTrustedMediaUrl } from "../lib/media-utils.ts";
import {
  type MediaCacheStats,
  type PlatformInfo,
  type WidgetSizePreset,
  getAutostartEnabled,
  getMediaCacheStats,
  getPlatformInfo,
  isTauriRuntime,
  pickAndExtractFirebaseKeyFromApk,
  setAutostartEnabled,
  setMediaCacheLimitMb,
  setWidgetLocked,
  setWidgetMode,
  setWidgetSize,
  toggleDesktopWidget,
} from "../lib/runtime.ts";
import { useAppUpdater } from "../lib/updater-context.tsx";

type SettingsSection = "profile" | "appearance" | "widget" | "cache" | "system" | "security";

const SETTINGS_NAV: {
  id: SettingsSection;
  label: string;
  subtitle: string;
  icon: typeof User;
}[] = [
  {
    id: "profile",
    label: "Hồ sơ & Tài khoản",
    subtitle: "Thông tin cá nhân, ảnh đại diện và chuyển đổi nhanh giữa các tài khoản đã lưu.",
    icon: User,
  },
  {
    id: "appearance",
    label: "Giao diện & Bảng tin",
    subtitle: "Tùy biến sắc thái phòng tối và bố cục xem khoảnh khắc trên màn hình chính.",
    icon: Palette,
  },
  {
    id: "widget",
    label: "Desktop Widget 2.0",
    subtitle: "Kích thước khung, phong cách hiển thị, ghim người thân VIP và chế độ Zen.",
    icon: PictureInPicture2,
  },
  {
    id: "cache",
    label: "Smart Cache & Media",
    subtitle: "Quản lý bộ nhớ đệm metadata và ảnh trên SSD để mở lại app tức thì.",
    icon: HardDrive,
  },
  {
    id: "system",
    label: "Thông báo & Hệ thống",
    subtitle: "Khởi động cùng hệ điều hành, chế độ ẩn danh, thông báo và cập nhật ứng dụng.",
    icon: Bell,
  },
  {
    id: "security",
    label: "Bảo mật & API Key",
    subtitle: "Quản lý khóa kết nối Firebase cục bộ (BYOK) và phiên đăng nhập hiện tại.",
    icon: Shield,
  },
];

interface ThemePreviewConfig {
  id: AppThemePreset;
  name: string;
  desc: string;
  canvas: string;
  sidebar: string;
  panel: string;
  elevated: string;
  accent: string;
  border: string;
  inspectorBorder: string;
  barPrimary: string;
  barMuted: string;
}

const THEME_OPTIONS: readonly ThemePreviewConfig[] = [
  {
    id: "obsidian",
    name: "Obsidian",
    desc: "Đen sâu điện ảnh, chuẩn phòng tối ảnh",
    canvas: "#08080A",
    sidebar: "#111116",
    panel: "#16161D",
    elevated: "#23232E",
    accent: "#FFB800",
    border: "rgba(255,255,255,0.12)",
    inspectorBorder: "rgba(255,255,255,0.10)",
    barPrimary: "rgba(250,249,246,0.52)",
    barMuted: "rgba(203,201,212,0.22)",
  },
  {
    id: "graphite",
    name: "Graphite Warm",
    desc: "Xám than ấm dịu mắt khi dùng ban đêm",
    canvas: "#141418",
    sidebar: "#1E1E24",
    panel: "#25252C",
    elevated: "#32323B",
    accent: "#FFBE1A",
    border: "rgba(255,250,240,0.15)",
    inspectorBorder: "rgba(255,250,240,0.12)",
    barPrimary: "rgba(251,250,247,0.54)",
    barMuted: "rgba(212,209,203,0.24)",
  },
  {
    id: "midnight",
    name: "Midnight Amber",
    desc: "Đen OLED sâu kết hợp sắc hổ phách trầm",
    canvas: "#050506",
    sidebar: "#0E0C10",
    panel: "#151217",
    elevated: "#221D24",
    accent: "#FFB000",
    border: "rgba(255,190,64,0.24)",
    inspectorBorder: "rgba(255,176,0,0.34)",
    barPrimary: "rgba(252,244,225,0.55)",
    barMuted: "rgba(212,200,180,0.24)",
  },
  {
    id: "tet",
    name: "Tết 2027",
    desc: "Đỏ sơn mài trầm, viền vàng kim, đèn lồng & hoa mai vàng",
    canvas: "#24050B",
    sidebar: "#3B0914",
    panel: "#310710",
    elevated: "#47101C",
    accent: "#FFD166",
    border: "rgba(255,209,102,0.42)",
    inspectorBorder: "rgba(255,209,102,0.38)",
    barPrimary: "rgba(255,244,218,0.68)",
    barMuted: "rgba(234,210,200,0.28)",
  },
];

function ThemePreviewThumbnail({
  theme,
  active,
}: {
  theme: ThemePreviewConfig;
  active: boolean;
}) {
  const isTetCard = theme.id === "tet";
  return (
    <div
      aria-hidden="true"
      style={{
        backgroundColor: theme.canvas,
        borderColor: active ? theme.accent : theme.border,
      }}
      className={`relative aspect-[16/10] w-full overflow-hidden rounded-xl border transition ${
        active ? "shadow-[0_0_20px_rgba(255,209,102,0.2)]" : ""
      }`}
    >
      {isTetCard ? (
        <>
          <TetFiligreeCorners compact />
          <TetBlossomCorner compact />
        </>
      ) : null}

      {/* Top mini window bar */}
      <div
        style={{ borderColor: theme.border, backgroundColor: theme.sidebar }}
        className="flex h-4 items-center justify-between border-b px-2"
      >
        <div className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#FF5F56]/85" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#FFBD2E]/85" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#27C93F]/85" />
        </div>
        <span
          style={{ backgroundColor: theme.elevated, borderColor: theme.border }}
          className="h-1.5 w-12 rounded-full border"
        />
        <span className="w-4" />
      </div>

      {/* Body: mini sidebar + mini feed + mini inspector */}
      <div className="grid h-[calc(100%-16px)] grid-cols-[30%_1fr_27%]">
        {/* Mini Sidebar */}
        <div
          style={{
            borderColor: theme.border,
            background: isTetCard
              ? "linear-gradient(180deg, #470D19 0%, #2B060E 100%)"
              : theme.sidebar,
          }}
          className="relative flex flex-col justify-between border-r p-1.5"
        >
          {/* Mini hanging lanterns for Tết 2027 thumbnail */}
          {isTetCard ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 60 16"
              className="pointer-events-none absolute inset-x-0 top-0 h-3 w-full"
            >
              <path
                d="M2,1 Q18,7 30,2 T58,1"
                fill="none"
                stroke="rgba(255,209,102,0.45)"
                strokeWidth="0.7"
              />
              <circle cx="11" cy="7.5" r="3.8" fill="#FFD166" opacity="0.26" />
              <ellipse cx="11" cy="7.5" rx="2.1" ry="2.5" fill="#E63946" />
              <line x1="11" y1="10" x2="11" y2="12.6" stroke="#FFD166" strokeWidth="0.6" />
              <circle cx="49" cy="7.5" r="3.8" fill="#FFD166" opacity="0.26" />
              <ellipse cx="49" cy="7.5" rx="2.1" ry="2.5" fill="#E63946" />
              <line x1="49" y1="10" x2="49" y2="12.6" stroke="#FFD166" strokeWidth="0.6" />
            </svg>
          ) : null}

          <div className="space-y-1.5 pt-0.5">
            {/* Mini Camera Brand Badge */}
            <div className="relative inline-flex items-center">
              <span
                style={{ backgroundColor: theme.accent }}
                className="flex h-3.5 w-4.5 items-center justify-center rounded-[4px]"
              >
                <span
                  style={{ backgroundColor: theme.canvas }}
                  className="h-1.5 w-1.5 rounded-full"
                />
              </span>
              {isTetCard ? (
                <span className="absolute -right-1 -top-1 h-2.5 w-2 rotate-[14deg] rounded-[1.5px] bg-[#E63946] ring-[0.8px] ring-[#FFD166]" />
              ) : null}
            </div>

            {/* Mini Nav Rows */}
            <div className="space-y-1">
              <div
                style={{
                  backgroundColor: isTetCard ? "rgba(255,209,102,0.22)" : "rgba(255,184,0,0.16)",
                  borderColor: theme.accent,
                }}
                className="h-2 w-full rounded-[3px] border"
              />
              <div
                style={{ backgroundColor: theme.barMuted }}
                className="h-1.5 w-4/5 rounded-[3px]"
              />
              <div
                style={{ backgroundColor: theme.barMuted }}
                className="h-1.5 w-3/4 rounded-[3px]"
              />
              <div
                style={{ backgroundColor: theme.barMuted }}
                className="h-1.5 w-2/3 rounded-[3px]"
              />
            </div>
          </div>

          <div
            style={{ backgroundColor: theme.elevated, borderColor: theme.border }}
            className="h-2 w-full rounded-[3px] border"
          />
        </div>

        {/* Mini Feed List */}
        <div className="flex flex-col justify-center gap-1.5 p-2">
          {[0.88, 0.72, 0.8].map((w, idx) => (
            <div key={w} className="flex items-center gap-1.5">
              <span
                style={{
                  backgroundColor: theme.elevated,
                  borderColor: idx === 0 ? theme.accent : theme.border,
                }}
                className="h-3 w-3 shrink-0 rounded-full border"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div
                  style={{ backgroundColor: theme.barPrimary, width: `${w * 100}%` }}
                  className="h-1.5 rounded-full"
                />
                <div
                  style={{ backgroundColor: theme.barMuted, width: `${(w - 0.22) * 100}%` }}
                  className="h-1 rounded-full"
                />
              </div>
            </div>
          ))}
        </div>

        {/* Mini Right Inspector */}
        <div className="p-1.5 pl-0">
          <div
            style={{
              backgroundColor: theme.panel,
              borderColor: theme.inspectorBorder,
            }}
            className="h-full w-full rounded-lg border"
          />
        </div>
      </div>

      {/* Active Badge */}
      {active ? (
        <span className="absolute right-1.5 top-1.5 z-20 inline-flex items-center gap-1 rounded-full border border-[#FFE8A3] bg-[linear-gradient(180deg,#FFE28A_0%,#FFD166_100%)] px-2 py-0.5 text-[10px] font-bold text-[#1F060A] shadow-md">
          <Check className="h-2.5 w-2.5 stroke-[2.6]" />
          <span>Đang dùng</span>
        </span>
      ) : null}
    </div>
  );
}

function formatBytesMb(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 ${
        checked
          ? "border-[var(--accent-amber)] bg-[var(--accent-amber)]"
          : "border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--border-amber)]"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4.5 w-4.5 rounded-full shadow-sm transition-transform duration-200 ${
          checked
            ? "translate-x-[21px] bg-[var(--accent-ink)]"
            : "translate-x-[2px] bg-[var(--text-secondary)]"
        }`}
      />
    </button>
  );
}

export function SettingsView() {
  const {
    client,
    apiKeyMasked,
    configureApiKey,
    profile,
    uid,
    friends,
    moments,
    savedAccounts,
    switchingAccount,
    switchAccount,
    setAddAccountOpen,
    settings,
    updateSettings,
    setWidgetPinnedFriend,
    clearCache,
    logout,
    refreshFeed,
    refreshProfile,
  } = useLocket();
  const {
    updateInfo,
    checking: checkingUpdate,
    checkNow,
    setModalOpen: setUpdateModalOpen,
  } = useAppUpdater();
  const toast = useToast();

  const [section, setSection] = useState<SettingsSection>("profile");
  const [newApiKey, setNewApiKey] = useState("");
  const [updatingKey, setUpdatingKey] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);

  const [firstName, setFirstName] = useState(profile?.firstName ?? "");
  const [lastName, setLastName] = useState(profile?.lastName ?? "");
  const [birthday, setBirthday] = useState(profile?.birthday ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [autostart, setAutostart] = useState(false);
  const [cacheStats, setCacheStats] = useState<OfflineCacheStats | null>(null);
  const [mediaCacheStats, setMediaCacheStats] = useState<MediaCacheStats | null>(null);
  const [warmingCache, setWarmingCache] = useState(false);
  const [platform, setPlatform] = useState<PlatformInfo>({
    os: "windows",
    displayServer: "win32",
    desktopEnvironment: "Windows",
    supportsDesktopPin: true,
    supportsWidgetPosition: true,
    isAppImage: false,
  });
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const isLinux = platform.os === "linux";
  const isLinuxWayland = isLinux && platform.displayServer === "wayland";
  const osLabel = isLinux ? "Ubuntu / Linux" : platform.os === "macos" ? "macOS" : "Windows";
  const safeAvatar = sanitizeTrustedMediaUrl(profile?.profilePictureUrl);
  const activeMeta = SETTINGS_NAV.find((n) => n.id === section) ?? SETTINGS_NAV[0];

  const refreshCacheStats = useCallback(async () => {
    const [meta, media] = await Promise.all([
      uid ? getOfflineCacheStats(uid).catch(() => null) : Promise.resolve(null),
      getMediaCacheStats().catch(() => null),
    ]);
    setCacheStats(meta);
    setMediaCacheStats(media);
  }, [uid]);

  useEffect(() => {
    setFirstName(profile?.firstName ?? "");
    setLastName(profile?.lastName ?? "");
    setBirthday(profile?.birthday ?? "");
  }, [profile?.firstName, profile?.lastName, profile?.birthday]);

  useEffect(() => {
    void getAutostartEnabled()
      .then(setAutostart)
      .catch(() => undefined);
    void getPlatformInfo()
      .then(setPlatform)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (section === "cache" || section === "profile") {
      void refreshCacheStats();
    }
  }, [refreshCacheStats, section]);

  async function handleCopyUid() {
    if (!uid) return;
    await navigator.clipboard.writeText(uid);
    setCopiedUid(true);
    toast.success("Đã sao chép UID tài khoản");
    window.setTimeout(() => setCopiedUid(false), 1800);
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!client) return;
    setSavingProfile(true);
    try {
      await client.user.updateProfile({
        firstName,
        lastName,
        ...(birthday.trim() ? { birthday: birthday.trim() } : {}),
      });
      await refreshProfile();
      toast.success("Đã cập nhật hồ sơ thành công!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarChange(file: File) {
    if (!client) return;
    setUploadingAvatar(true);
    try {
      const webpBytes = await convertImageBlobToSquareWebp(file, 512, 0.9);
      await client.user.updateAvatar(webpBytes);
      await refreshProfile();
      toast.success("Đã cập nhật ảnh đại diện!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleWidgetModeChange(mode: WidgetPinMode) {
    updateSettings({ widgetMode: mode });
    await setWidgetMode(mode);
  }

  async function handleWidgetSizeChange(preset: WidgetSizePreset) {
    updateSettings({ widgetSize: preset });
    await setWidgetSize(preset);
  }

  async function handleToggleLock(locked: boolean) {
    updateSettings({ widgetLocked: locked });
    await setWidgetLocked(locked);
  }

  async function handleToggleAutostart(next: boolean) {
    try {
      await setAutostartEnabled(next);
      setAutostart(next);
      toast.success(
        next
          ? `Đã bật tự khởi động Keepframe cùng ${osLabel}!`
          : `Đã tắt tự khởi động cùng ${osLabel}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleWarmMediaCache() {
    if (warmingCache) return;
    setWarmingCache(true);
    try {
      const urls = [
        ...moments.map((m) => m.thumbnailUrl ?? m.imageUrl),
        ...friends.map((f) => f.profile?.profilePictureUrl),
      ];
      await warmMediaCacheForUrls(urls, 48);
      window.setTimeout(() => {
        void refreshCacheStats();
        setWarmingCache(false);
      }, 900);
      toast.success("Đang tải sẵn ảnh vào Smart Cache để mở lại tức thì!");
    } catch {
      setWarmingCache(false);
    }
  }

  async function handleChangeMediaCacheLimit(limitMb: number) {
    try {
      const next = await setMediaCacheLimitMb(limitMb);
      setMediaCacheStats(next);
      toast.info(`Đã đặt giới hạn Smart Media Cache tối đa ${next.limitMb} MB`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleClearMediaCacheOnly() {
    try {
      await clearSmartMediaCache();
      await refreshCacheStats();
      toast.success("Đã dọn sạch bộ nhớ đệm ảnh cục bộ.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleClearAllCache() {
    await clearCache();
    setCacheStats({
      momentCount: 0,
      friendCount: 0,
      conversationCount: 0,
      messageThreadCount: 0,
      rollcallWeekCount: 0,
      estimatedKb: 0,
    });
    toast.info("Đã xóa toàn bộ bộ nhớ đệm offline. Đang đồng bộ lại...");
    await refreshFeed();
    await refreshCacheStats();
  }

  async function handleUpdateKeyManual() {
    if (!newApiKey.trim()) return;
    setUpdatingKey(true);
    try {
      await configureApiKey(newApiKey.trim(), false);
      setNewApiKey("");
      toast.success("Đã xác thực và cập nhật Firebase API Key.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setUpdatingKey(false);
    }
  }

  async function handleExtractKeyApk() {
    setUpdatingKey(true);
    try {
      const extracted = await pickAndExtractFirebaseKeyFromApk();
      if (!extracted) return;
      await configureApiKey(extracted, true);
      toast.success("Đã trích xuất và cập nhật Firebase API Key từ gói cài đặt!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setUpdatingKey(false);
    }
  }

  const usedPct = mediaCacheStats
    ? Math.min(
        100,
        Math.round(
          (mediaCacheStats.totalBytes / Math.max(1, mediaCacheStats.limitMb * 1024 * 1024)) * 100,
        ),
      )
    : 0;
  const isTet = settings.appTheme === "tet";

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-7 p-5 md:grid-cols-[264px_minmax(0,1fr)] md:p-8 lg:gap-9 lg:p-10">
      {/* Left Settings Navigation Column */}
      <aside className="min-w-0">
        <div className="md:sticky md:top-0 md:space-y-5">
          <div className="hidden px-2 md:block">
            <h1 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Cài đặt
            </h1>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
              Tùy chỉnh tài khoản, giao diện và trải nghiệm Keepframe.
            </p>
          </div>

          <nav
            aria-label="Danh mục cài đặt"
            className="kf-no-scrollbar flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:space-y-1 md:overflow-visible"
          >
            {SETTINGS_NAV.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "border-transparent bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] md:bg-transparent"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Right Focused Settings Content */}
      <div className="min-w-0 space-y-6">
        {/* Clear Section Heading Anchor */}
        <header className="border-b border-[var(--border-hairline)] pb-4">
          <h2 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            {activeMeta?.label}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
            {activeMeta?.subtitle}
          </p>
        </header>

        {/* SECTION 1: PROFILE & MULTI-ACCOUNT */}
        {section === "profile" ? (
          <div className="space-y-6">
            {/* Profile Hero Card */}
            <div className="relative">
              {isTet ? (
                <TetCardConfetti insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.92} />
              ) : null}
              <section className="kf-surface relative overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
                {isTet ? <TetBlossomCorner /> : null}
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-5">
                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0">
                      {safeAvatar ? (
                        <img
                          src={safeAvatar}
                          alt={profile?.displayName ?? "Tài khoản Locket"}
                          referrerPolicy="no-referrer"
                          className="h-[72px] w-[72px] rounded-full border-2 border-[var(--border-strong)] object-cover shadow-md"
                        />
                      ) : (
                        <div className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 border-[var(--border-amber)] bg-[var(--accent-amber-soft)] font-display text-2xl font-bold text-[var(--accent-amber)]">
                          {(profile?.displayName ?? "L").slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      {isTet ? (
                        <TetLuckyEnvelope className="absolute -right-[4px] -top-[8px] h-[30px] w-[25px] rotate-[14deg]" />
                      ) : null}
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleAvatarChange(f);
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingAvatar}
                        onClick={() => avatarInputRef.current?.click()}
                        aria-label="Đổi ảnh đại diện"
                        title="Đổi ảnh đại diện"
                        className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-[var(--bg-panel)] bg-[var(--accent-amber)] text-[var(--accent-ink)] shadow-md transition hover:scale-105 hover:bg-[var(--accent-amber-hover)] disabled:opacity-50"
                      >
                        <Camera className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="truncate font-display text-xl font-bold tracking-tight text-[var(--text-primary)]">
                        {profile?.displayName ?? "Tài khoản Locket"}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
                        {profile?.username ? (
                          <span className="font-medium text-[var(--text-primary)]">
                            @{profile.username}
                          </span>
                        ) : null}
                        {uid ? (
                          <button
                            type="button"
                            onClick={() => void handleCopyUid()}
                            title="Sao chép UID"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono-code text-xs text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                          >
                            <span>{uid.slice(0, 12)}…</span>
                            {copiedUid ? (
                              <Check className="h-3 w-3 text-[var(--success)]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setAddAccountOpen(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)]"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>Thêm tài khoản ({savedAccounts.length || 1})</span>
                  </button>
                </div>

                {savedAccounts.length > 1 ? (
                  <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-5">
                    <span className="mr-1 text-[13px] font-medium text-[var(--text-muted)]">
                      Chuyển nhanh:
                    </span>
                    {savedAccounts.map((acc) => {
                      const isCurrent = acc.uid === uid;
                      const label =
                        acc.displayName || acc.username || acc.email || acc.uid.slice(0, 8);
                      return (
                        <button
                          key={acc.uid}
                          type="button"
                          disabled={isCurrent || switchingAccount}
                          onClick={() => void switchAccount(acc.uid)}
                          className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${
                            isCurrent
                              ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                              : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-amber)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {label}
                          {isCurrent ? " (Hiện tại)" : ""}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            </div>

            {/* Personal Info Form */}
            <section className="kf-surface rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
              <div className="mb-5">
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Thông tin cá nhân
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Cập nhật tên hiển thị và ngày sinh đồng bộ trực tiếp lên tài khoản Locket.
                </p>
              </div>

              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="settings-last-name"
                      className="mb-2 block text-[13px] font-semibold text-[var(--text-secondary)]"
                    >
                      Họ
                    </label>
                    <input
                      id="settings-last-name"
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Nhập họ"
                      className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="settings-first-name"
                      className="mb-2 block text-[13px] font-semibold text-[var(--text-secondary)]"
                    >
                      Tên
                    </label>
                    <input
                      id="settings-first-name"
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Nhập tên"
                      className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="settings-birthday"
                      className="mb-2 block text-[13px] font-semibold text-[var(--text-secondary)]"
                    >
                      Ngày sinh
                    </label>
                    <input
                      id="settings-birthday"
                      type="date"
                      value={birthday}
                      onChange={(e) => setBirthday(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm text-[var(--text-primary)] transition focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end border-t border-[var(--border-hairline)] pt-4">
                  <button
                    type="submit"
                    disabled={savingProfile || !client}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--accent-amber)] px-5 text-sm font-bold text-[var(--accent-ink)] shadow-[0_8px_20px_rgba(255,184,0,0.2)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)] disabled:shadow-none"
                  >
                    <Save className="h-4 w-4" />
                    <span>{savingProfile ? "Đang lưu..." : "Lưu thay đổi"}</span>
                  </button>
                </div>
              </form>
            </section>
          </div>
        ) : null}

        {/* SECTION 2: APPEARANCE & FEED LAYOUT */}
        {section === "appearance" ? (
          <div className="space-y-6">
            <section className="kf-surface space-y-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Sắc thái giao diện phòng tối
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Chọn tông nền tối giúp ảnh của bạn bè nổi bật nhất theo ánh sáng môi trường.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {THEME_OPTIONS.map((t) => {
                  const active = settings.appTheme === t.id;
                  const isTetOption = t.id === "tet";
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updateSettings({ appTheme: t.id })}
                      aria-pressed={active}
                      className={`group relative flex h-full w-full flex-col items-center gap-2.5 overflow-hidden rounded-2xl border p-3 text-center transition ${
                        active
                          ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] shadow-[0_0_24px_rgba(255,209,102,0.14)]"
                          : isTetOption
                            ? "border-[rgba(255,209,102,0.28)] bg-[var(--bg-surface)] hover:border-[var(--border-amber)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <ThemePreviewThumbnail theme={t} active={active} />
                      <div className="relative z-10 px-1">
                        <div
                          className={`font-display text-sm font-bold ${
                            active ? "text-[var(--accent-amber)]" : "text-[var(--text-primary)]"
                          }`}
                        >
                          {t.name}
                        </div>
                        <div className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {t.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="kf-surface space-y-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Bố cục Bảng tin &amp; Thanh điều hướng
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Tùy chỉnh không gian xem ảnh trên cửa sổ chính.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ feedLayout: "split" })}
                  aria-pressed={settings.feedLayout === "split"}
                  className={`flex flex-col items-start gap-2 rounded-2xl border p-5 text-left transition ${
                    settings.feedLayout === "split"
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 text-sm font-bold text-[var(--text-primary)]">
                    <Columns2 className="h-4.5 w-4.5 text-[var(--accent-amber)]" />
                    <span>Chia đôi (Split View)</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    Lưới ảnh nhóm theo ngày bên trái, khung xem ảnh Ambient Glow cố định bên phải.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => updateSettings({ feedLayout: "gallery" })}
                  aria-pressed={settings.feedLayout === "gallery"}
                  className={`flex flex-col items-start gap-2 rounded-2xl border p-5 text-left transition ${
                    settings.feedLayout === "gallery"
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 text-sm font-bold text-[var(--text-primary)]">
                    <LayoutGrid className="h-4.5 w-4.5 text-[var(--accent-amber)]" />
                    <span>Lưới ảnh toàn màn hình</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    Tối đa diện tích ảnh, nhấn vào ảnh để mở rạp Lightbox kèm dải Filmstrip bên
                    dưới.
                  </p>
                </button>
              </div>

              <div className="flex items-center justify-between gap-6 border-t border-[var(--border-hairline)] pt-5">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Thu gọn thanh điều hướng bên trái
                  </div>
                  <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                    Chỉ hiển thị biểu tượng (74px) để mở rộng diện tích xem ảnh trên màn hình nhỏ.
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.sidebarCollapsed}
                  onChange={(next) => updateSettings({ sidebarCollapsed: next })}
                  label="Thu gọn thanh điều hướng"
                />
              </div>
            </section>
          </div>
        ) : null}

        {/* SECTION 3: DESKTOP WIDGET 2.0 */}
        {section === "widget" ? (
          <section className="kf-surface space-y-6 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Khung ảnh trên màn hình nền
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Cửa sổ mini bo tròn hiển thị Locket mới nhất ngay trên desktop.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void toggleDesktopWidget()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent-amber)] px-4 text-sm font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)]"
              >
                <PictureInPicture2 className="h-4 w-4" />
                <span>Bật / Tắt Widget</span>
              </button>
            </div>

            {/* Pin Mode */}
            <div className="space-y-3 border-b border-[var(--border-hairline)] pb-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Monitor className="h-4.5 w-4.5 text-[var(--accent-amber)]" />
                  <span>Chế độ ghim Widget</span>
                </div>
                {isLinux ? (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono-code text-xs ${
                      isLinuxWayland
                        ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    }`}
                  >
                    <span>{platform.displayServer.toUpperCase()}</span>
                    {platform.desktopEnvironment ? (
                      <span className="opacity-75">· {platform.desktopEnvironment}</span>
                    ) : null}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void handleWidgetModeChange("desktop")}
                  className={`rounded-2xl border p-4 text-left transition ${
                    settings.widgetMode === "desktop"
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="text-sm font-bold text-[var(--text-primary)]">
                    Ghim trên Desktop
                  </div>
                  <div className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {isLinux
                      ? isLinuxWayland
                        ? "Gửi gợi ý hạ xuống lớp nền (phụ thuộc compositor Wayland; đầy đủ trên X11/XWayland)."
                        : "Ghim dưới các cửa sổ ứng dụng trên mọi workspace (X11/EWMH)."
                      : "Cố định trên hình nền, không che cửa sổ làm việc và không ẩn khi nhấn Win + D."}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleWidgetModeChange("floating")}
                  className={`rounded-2xl border p-4 text-left transition ${
                    settings.widgetMode === "floating"
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="text-sm font-bold text-[var(--text-primary)]">
                    Luôn nổi trên cùng (Floating)
                  </div>
                  <div className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    Hiển thị nổi phía trên mọi cửa sổ ứng dụng khác.
                  </div>
                </button>
              </div>

              {isLinuxWayland ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border-amber)]/60 bg-[var(--accent-amber-soft)]/70 px-4 py-3 text-[13px] text-[var(--text-secondary)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-amber)]" />
                  <p className="leading-relaxed">
                    GNOME Wayland giới hạn tự nhớ tọa độ{" "}
                    <span className="font-mono-code">(x, y)</span>. Khởi chạy bằng{" "}
                    <span className="font-mono-code text-[var(--accent-amber)]">
                      KEEPFRAME_FORCE_X11=1 keepframe-desktop
                    </span>{" "}
                    nếu muốn ghim cố định trên lớp nền.
                  </p>
                </div>
              ) : null}
            </div>

            {/* Size & Theme */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-[var(--text-secondary)]">
                  Kích thước Widget
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "sm", label: "Nhỏ", sub: "280px" },
                      { id: "md", label: "Vừa", sub: "356px" },
                      { id: "lg", label: "Lớn", sub: "432px" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleWidgetSizeChange(opt.id)}
                      className={`rounded-xl border px-3 py-2.5 text-center transition ${
                        settings.widgetSize === opt.id
                          ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] font-bold text-[var(--accent-amber)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="text-sm">{opt.label}</div>
                      <div className="mt-0.5 font-mono-code text-xs opacity-75">{opt.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[13px] font-semibold text-[var(--text-secondary)]">
                  Phong cách khung
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "obsidian", label: "Obsidian" },
                      { id: "polaroid", label: "Polaroid" },
                      { id: "ambient", label: "Ambient" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateSettings({ widgetTheme: opt.id as WidgetFrameTheme })}
                      className={`rounded-xl border px-3 py-3.5 text-center text-sm transition ${
                        settings.widgetTheme === opt.id
                          ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] font-bold text-[var(--accent-amber)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* VIP Pin, Slideshow, Opacity */}
            <div className="grid grid-cols-1 gap-4 border-b border-[var(--border-hairline)] pb-6 sm:grid-cols-3">
              <div className="space-y-2">
                <label
                  htmlFor="widget-vip-pin"
                  className="block text-[13px] font-semibold text-[var(--text-secondary)]"
                >
                  Ghim người thân (VIP)
                </label>
                <select
                  id="widget-vip-pin"
                  value={(uid ? settings.widgetPinnedFriendByAccount[uid] : null) ?? ""}
                  onChange={(e) => {
                    const next = e.target.value || null;
                    setWidgetPinnedFriend(next);
                    if (next) {
                      void refreshFeed(next);
                    }
                  }}
                  className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                >
                  <option value="">Tất cả bạn bè ({friends.length})</option>
                  {friends.map((f) => (
                    <option key={f.uid} value={f.uid}>
                      {f.profile?.displayName ?? f.uid.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="widget-slideshow"
                  className="block text-[13px] font-semibold text-[var(--text-secondary)]"
                >
                  Tự chuyển Slideshow
                </label>
                <select
                  id="widget-slideshow"
                  value={settings.widgetSlideshowSec}
                  onChange={(e) => updateSettings({ widgetSlideshowSec: Number(e.target.value) })}
                  className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                >
                  <option value={0}>Tắt</option>
                  <option value={8}>Mỗi 8 giây</option>
                  <option value={15}>Mỗi 15 giây</option>
                  <option value={30}>Mỗi 30 giây</option>
                </select>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="widget-opacity"
                  className="block text-[13px] font-semibold text-[var(--text-secondary)]"
                >
                  Độ rõ khi nghỉ
                </label>
                <select
                  id="widget-opacity"
                  value={settings.widgetIdleOpacity}
                  onChange={(e) =>
                    updateSettings({
                      widgetIdleOpacity: Number(e.target.value) as WidgetIdleOpacity,
                    })
                  }
                  className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                >
                  <option value={100}>100% (Rõ nét)</option>
                  <option value={85}>85% (Hòa nền nhẹ)</option>
                  <option value={70}>70% (Tối giản)</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              <div className="flex items-center justify-between gap-6 pb-4">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Chế độ Zen (tự ẩn nút khi không di chuột)
                  </div>
                  <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                    Chỉ giữ ảnh &amp; chú thích tinh gọn, hiện đủ nút điều khiển khi đưa chuột vào.
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.widgetZenMode}
                  onChange={(next) => updateSettings({ widgetZenMode: next })}
                  label="Chế độ Zen tự ẩn nút Widget"
                />
              </div>

              <div className="flex items-center justify-between gap-6 pt-4">
                <div className="flex items-center gap-3">
                  <Lock className="h-4.5 w-4.5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Khóa vị trí &amp; chống đóng nhầm
                    </div>
                    <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                      Khóa kéo thả tọa độ và chặn thao tác đóng nhầm cửa sổ Widget.
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.widgetLocked}
                  onChange={(next) => void handleToggleLock(next)}
                  label="Khóa vị trí Widget"
                />
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION 4: SMART CACHE 2.0 DASHBOARD */}
        {section === "cache" ? (
          <section className="kf-surface space-y-6 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Smart Cache 2.0
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Lưu cục bộ metadata (Dexie) và bộ nhớ đệm ảnh để mở lại app &amp; lướt ảnh tức thì
                  không cần tải lại mạng.
                </p>
              </div>
              <button
                type="button"
                disabled={warmingCache}
                onClick={() => void handleWarmMediaCache()}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-4 text-sm font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)] disabled:opacity-50"
              >
                <Flame className="h-4 w-4" />
                <span>{warmingCache ? "Đang tải sẵn..." : "Làm ấm Cache ảnh"}</span>
              </button>
            </div>

            {/* Storage Breakdown */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                <div className="text-[13px] font-semibold text-[var(--text-secondary)]">
                  Metadata cục bộ (IndexedDB)
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                  ~{cacheStats?.estimatedKb ?? 0} KB
                </div>
                <div className="mt-2 text-[13px] leading-relaxed text-[var(--text-muted)] tabular-nums">
                  {cacheStats?.momentCount ?? 0}/{MAX_CACHED_MOMENTS_PER_USER} tin ·{" "}
                  {cacheStats?.friendCount ?? 0} bạn bè · {cacheStats?.messageThreadCount ?? 0} hội
                  thoại · {cacheStats?.rollcallWeekCount ?? 0} tuần Rollcall
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-center justify-between text-[13px] font-semibold text-[var(--text-secondary)]">
                  <span>Ảnh &amp; Avatar cục bộ (SSD)</span>
                  <span className="font-mono-code text-xs text-[var(--text-muted)] tabular-nums">
                    {usedPct}%
                  </span>
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                  {isTauriRuntime()
                    ? `${formatBytesMb(mediaCacheStats?.totalBytes ?? 0)} / ${mediaCacheStats?.limitMb ?? 200} MB`
                    : "Cache trình duyệt"}
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--bg-input)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-amber)] transition-all"
                    style={{ width: `${usedPct}%` }}
                  />
                </div>
                <div className="mt-2 text-[13px] text-[var(--text-muted)] tabular-nums">
                  {isTauriRuntime()
                    ? `${mediaCacheStats?.fileCount ?? 0} ảnh đã lưu cục bộ (tự động dọn LRU)`
                    : "Bản desktop native lưu trực tiếp xuống ổ đĩa qua kfmedia://"}
                </div>
              </div>
            </div>

            {isTauriRuntime() ? (
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-5">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Giới hạn dung lượng Smart Media Cache
                </div>
                <div className="flex flex-wrap gap-2">
                  {[100, 200, 350, 500].map((mb) => {
                    const active = (mediaCacheStats?.limitMb ?? 200) === mb;
                    return (
                      <button
                        key={mb}
                        type="button"
                        onClick={() => void handleChangeMediaCacheLimit(mb)}
                        className={`rounded-xl border px-3.5 py-2 font-mono-code text-xs font-semibold transition tabular-nums ${
                          active
                            ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {mb} MB
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-hairline)] pt-5">
              {isTauriRuntime() ? (
                <button
                  type="button"
                  onClick={() => void handleClearMediaCacheOnly()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Chỉ xóa cache ảnh</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleClearAllCache()}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-4 text-sm font-semibold text-[var(--danger)] transition hover:bg-red-500/20"
              >
                <Trash2 className="h-4 w-4" />
                <span>Xóa toàn bộ bộ nhớ đệm</span>
              </button>
            </div>
          </section>
        ) : null}

        {/* SECTION 5: NOTIFICATIONS, SYSTEM & AUTO-UPDATE */}
        {section === "system" ? (
          <div className="space-y-6">
            <section className="kf-surface divide-y divide-[var(--border-hairline)] rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-6">
              <div className="flex items-center justify-between gap-6 py-5">
                <div className="flex items-start gap-3.5">
                  <Power className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Tự khởi động cùng {osLabel} (chế độ nền)
                    </div>
                    <div className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {isLinux
                        ? "Tự tạo ~/.config/autostart/keepframe.desktop cho bản .deb và AppImage."
                        : "Bật máy lên là Widget tự xuất hiện trên Desktop & đồng bộ ngầm."}
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={autostart}
                  onChange={(next) => void handleToggleAutostart(next)}
                  label={`Tự khởi động cùng ${osLabel}`}
                />
              </div>

              <div className="flex items-center justify-between gap-6 py-5">
                <div className="flex items-start gap-3.5">
                  <PictureInPicture2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Tự mở Widget khi mở LocketDesk
                    </div>
                    <div className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      Tự động hiện Widget ngay khi bạn mở cửa sổ chính.
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.openWidgetOnStart}
                  onChange={(next) => updateSettings({ openWidgetOnStart: next })}
                  label="Tự mở Widget khi mở LocketDesk"
                />
              </div>

              <div className="flex items-center justify-between gap-6 py-5">
                <div className="flex items-start gap-3.5">
                  <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Chế độ ẩn danh (Ghost Mode)
                    </div>
                    <div className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      Ẩn trạng thái Đã xem trên cả Tin nhắn và Locket của bạn bè.
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.ghostMode}
                  onChange={(next) => updateSettings({ ghostMode: next })}
                  label="Chế độ ẩn danh Ghost Mode"
                />
              </div>

              <div className="flex items-center justify-between gap-6 py-5">
                <div className="flex items-start gap-3.5">
                  <Bell className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Thông báo {osLabel} khi có Locket hoặc Tin nhắn mới
                    </div>
                    <div className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      Hiển thị ảnh thu nhỏ &amp; avatar ngay trên thông báo hệ thống.
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.notificationsEnabled}
                  onChange={(next) => updateSettings({ notificationsEnabled: next })}
                  label={`Thông báo ${osLabel}`}
                />
              </div>

              <div className="flex items-center justify-between gap-6 py-5">
                <div className="flex items-start gap-3.5">
                  <UserPlus className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Thông báo chạy ngầm cho các tài khoản phụ trong Vault
                    </div>
                    <div className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      Tự động kiểm tra tin nhắn chưa đọc trên cả những tài khoản đã lưu khác mà
                      không cần chuyển nick.
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={settings.multiAccountNotify}
                  onChange={(next) => updateSettings({ multiAccountNotify: next })}
                  label="Thông báo chạy ngầm đa tài khoản"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 py-5">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Chu kỳ đồng bộ nền
                  </div>
                  <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                    Tần suất kiểm tra ảnh mới tự động cho Widget &amp; Thông báo.
                  </div>
                </div>
                <select
                  aria-label="Chu kỳ đồng bộ nền"
                  value={settings.pollIntervalSec}
                  onChange={(e) => updateSettings({ pollIntervalSec: Number(e.target.value) })}
                  className="h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                >
                  <option value={30}>Mỗi 30 giây</option>
                  <option value={45}>Mỗi 45 giây (Khuyên dùng)</option>
                  <option value={60}>Mỗi 60 giây</option>
                  <option value={0}>Tắt tự động</option>
                </select>
              </div>
            </section>

            {/* Auto-Update */}
            <section className="kf-surface flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-bold text-[var(--text-primary)]">
                      Cập nhật Keepframe tự động
                    </span>
                    <span className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono-code text-xs text-[var(--text-secondary)]">
                      v{updateInfo?.currentVersion ?? "2.4.1"}
                    </span>
                    {updateInfo?.hasUpdate ? (
                      <span className="rounded-full border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent-amber)]">
                        Có bản mới v{updateInfo.latestVersion}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 text-[13px] text-[var(--text-secondary)]">
                    Kiểm tra bản phát hành trực tiếp từ GitHub Releases kèm xác thực bắt buộc
                    SHA-256.
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {updateInfo?.hasUpdate ? (
                  <button
                    type="button"
                    onClick={() => setUpdateModalOpen(true)}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent-amber)] px-4 text-sm font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)]"
                  >
                    <Download className="h-4 w-4" />
                    <span>Cài v{updateInfo.latestVersion}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => void checkNow(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${checkingUpdate ? "animate-spin text-[var(--accent-amber)]" : ""}`}
                  />
                  <span>{checkingUpdate ? "Đang kiểm tra..." : "Kiểm tra cập nhật"}</span>
                </button>
              </div>
            </section>
          </div>
        ) : null}

        {/* SECTION 6: SECURITY, BYOK API KEY & SIGN OUT */}
        {section === "security" ? (
          <div className="space-y-6">
            <section className="kf-surface space-y-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                      Cấu hình kết nối (Firebase API Key)
                    </h3>
                    <div className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                      Key hiện tại:{" "}
                      <span className="font-mono-code text-[var(--text-primary)]">
                        {apiKeyMasked ?? "Chưa thiết lập"}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={updatingKey}
                  onClick={() => void handleExtractKeyApk()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-4 text-sm font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileArchive className="h-4 w-4" />
                  <span>{updatingKey ? "Đang xác thực..." : "Trích từ file cài đặt"}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <input
                  type="text"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder="Dán Firebase API Key mới (AIzaSy...)"
                  className="font-mono-code h-11 min-w-[220px] flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!newApiKey.trim() || updatingKey}
                  onClick={() => void handleUpdateKeyManual()}
                  className="h-11 shrink-0 rounded-xl bg-[var(--accent-amber)] px-5 text-sm font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                >
                  {updatingKey ? "Đang kiểm tra..." : "Kiểm tra & Lưu"}
                </button>
              </div>
            </section>

            <section className="kf-surface flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-card)] border border-red-500/25 bg-[var(--bg-panel)] p-6">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--danger)]">
                  Đăng xuất tài khoản hiện tại
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  Xóa phiên đăng nhập của tài khoản này khỏi kho mã hóa cục bộ (các tài khoản khác
                  trong Vault vẫn được giữ nguyên).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-4 text-sm font-bold text-[var(--danger)] transition hover:bg-red-500/20"
              >
                <LogOut className="h-4 w-4" />
                <span>Đăng xuất</span>
              </button>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
