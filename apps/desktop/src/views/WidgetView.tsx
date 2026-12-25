import { DEFAULT_QUICK_REACTIONS, parseReviewOverlay, sanitizeCaptionText } from "@keepframe/core";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lock,
  MessageCircle,
  Monitor,
  Pin,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { type FormEvent, type WheelEvent, useEffect, useMemo, useRef, useState } from "react";
import { KeepframeLogo } from "../components/KeepframeLogo.tsx";
import {
  NoelCardSnowDrift,
  NoelCornerFrost,
  NoelSantaHat,
  NoelSnowflakeMark,
  NoelWidgetFrostCorners,
  NoelWidgetLights,
} from "../components/NoelDecorations.tsx";
import { OverlayPill } from "../components/OverlayPill.tsx";
import { SmartMediaImage } from "../components/SmartMediaImage.tsx";
import {
  TetBlossomCorner,
  TetBlossomMark,
  TetCardConfetti,
  TetFestivalCap,
  TetWidgetCornerGlow,
  TetWidgetLights,
} from "../components/TetDecorations.tsx";
import {
  type WidgetFrameTheme,
  type WidgetIdleOpacity,
  useLocket,
} from "../lib/client-context.tsx";
import { prefetchAdjacentMoments, useCachedMediaUrl } from "../lib/media-cache.ts";
import { formatRelativeTimeVi, sanitizeTrustedMediaUrl } from "../lib/media-utils.ts";
import {
  type PlatformInfo,
  type WidgetSizePreset,
  broadcastAppEvent,
  getPlatformInfo,
  setWidgetLocked,
  setWidgetMode,
  setWidgetSize,
  showMainAppWindow,
  toggleDesktopWidget,
} from "../lib/runtime.ts";
import {
  filterWidgetMoments,
  getNextSlideshowIndex,
  getNoelCountdownLabel,
  getTetCountdownLabel,
  getWidgetSizeTokens,
} from "../lib/widget-helpers.ts";

const WIDGET_LARGE_REACTIONS = ["💛", "🔥", "😍", "💕", "😂"] as const;
const STORY_SEG_KEYS = ["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"] as const;
const MAX_STORY_SEGMENTS = STORY_SEG_KEYS.length;

export function WidgetView() {
  const {
    client,
    uid,
    authStatus,
    friends,
    moments,
    settings,
    updateSettings,
    setWidgetPinnedFriend,
    refreshFeed,
    loadMoreFeed,
    feedLoading,
    feedLoadingMore,
    isFeedExhausted,
  } = useLocket();

  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [vipQuery, setVipQuery] = useState("");
  const [reactFeedback, setReactFeedback] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [platform, setPlatform] = useState<PlatformInfo | null>(null);

  const reactTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const widgetVideoRef = useRef<HTMLVideoElement | null>(null);
  const wheelCooldownRef = useRef(0);
  const prevScopeRef = useRef<string | null>(null);
  const fetchedPinnedScopeRef = useRef<string | null>(null);

  const pinnedFriendUid = uid ? (settings.widgetPinnedFriendByAccount[uid] ?? null) : null;
  const pinnedFriend = useMemo(
    () => (pinnedFriendUid ? (friends.find((f) => f.uid === pinnedFriendUid) ?? null) : null),
    [friends, pinnedFriendUid],
  );

  const filteredVipFriends = useMemo(() => {
    const q = vipQuery.trim().toLowerCase();
    const list = q
      ? friends.filter((f) => {
          const name = f.profile?.displayName?.toLowerCase() ?? "";
          const username = f.profile?.username?.toLowerCase() ?? "";
          return name.includes(q) || username.includes(q) || f.uid.toLowerCase().includes(q);
        })
      : [...friends];
    if (pinnedFriendUid) {
      list.sort((a, b) => (a.uid === pinnedFriendUid ? -1 : b.uid === pinnedFriendUid ? 1 : 0));
    }
    return list;
  }, [friends, vipQuery, pinnedFriendUid]);

  const visibleMoments = useMemo(
    () => filterWidgetMoments(moments, pinnedFriendUid),
    [moments, pinnedFriendUid],
  );

  const sizeTokens = useMemo(() => getWidgetSizeTokens(settings.widgetSize), [settings.widgetSize]);

  useEffect(() => {
    void getPlatformInfo()
      .then(setPlatform)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void setWidgetMode(settings.widgetMode);
  }, [settings.widgetMode]);

  useEffect(() => {
    void setWidgetLocked(settings.widgetLocked);
  }, [settings.widgetLocked]);

  useEffect(() => {
    void setWidgetSize(settings.widgetSize);
  }, [settings.widgetSize]);

  useEffect(() => {
    if (visibleMoments.length === 0) {
      setIndex(0);
    } else if (index >= visibleMoments.length) {
      setIndex(visibleMoments.length - 1);
    }
  }, [visibleMoments.length, index]);

  // Reset index when switching VIP pinned friend or active account
  const scopeKey = `${uid ?? ""}:${pinnedFriendUid ?? ""}`;
  useEffect(() => {
    if (prevScopeRef.current !== null && prevScopeRef.current !== scopeKey) {
      setIndex(0);
      setReplyOpen(false);
      setReplyText("");
    }
    prevScopeRef.current = scopeKey;
  }, [scopeKey]);

  // Automatically fetch dedicated history (30 moments) whenever a VIP friend is pinned
  useEffect(() => {
    if (authStatus !== "authenticated" || !client || !uid || !pinnedFriendUid) {
      fetchedPinnedScopeRef.current = null;
      return;
    }
    const pinScope = `${uid}:${pinnedFriendUid}`;
    if (fetchedPinnedScopeRef.current === pinScope) return;
    fetchedPinnedScopeRef.current = pinScope;
    void refreshFeed(pinnedFriendUid);
  }, [authStatus, client, uid, pinnedFriendUid, refreshFeed]);

  // Seamless pagination when browsing near the end of a pinned VIP friend's moments
  const pinnedExhausted = pinnedFriendUid ? isFeedExhausted(pinnedFriendUid) : true;
  useEffect(() => {
    if (
      authStatus !== "authenticated" ||
      !client ||
      !pinnedFriendUid ||
      feedLoading ||
      feedLoadingMore ||
      pinnedExhausted ||
      visibleMoments.length === 0
    ) {
      return;
    }
    if (index >= visibleMoments.length - 3) {
      void loadMoreFeed(pinnedFriendUid);
    }
  }, [
    authStatus,
    client,
    pinnedFriendUid,
    feedLoading,
    feedLoadingMore,
    pinnedExhausted,
    visibleMoments.length,
    index,
    loadMoreFeed,
  ]);

  useEffect(() => {
    if (visibleMoments.length > 1) {
      prefetchAdjacentMoments(visibleMoments, index);
    }
  }, [visibleMoments, index]);

  useEffect(() => {
    return () => {
      if (reactTimerRef.current !== null) window.clearTimeout(reactTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (replyOpen) {
      window.setTimeout(() => replyInputRef.current?.focus(), 30);
    }
  }, [replyOpen]);

  const active = visibleMoments[index] ?? visibleMoments[0] ?? null;
  const isOwnMoment = Boolean(active && uid && active.userUid === uid);
  const authorName = active?.author?.displayName ?? "LocketDesk Widget";
  const authorAvatar = sanitizeTrustedMediaUrl(active?.author?.profilePictureUrl);
  const rawSafeVideoUrl = sanitizeTrustedMediaUrl(active?.videoUrl);
  const safeVideoUrl = useCachedMediaUrl(rawSafeVideoUrl) ?? rawSafeVideoUrl;
  const safePosterUrl = sanitizeTrustedMediaUrl(active?.thumbnailUrl);
  const safeImageUrl = sanitizeTrustedMediaUrl(active?.imageUrl ?? active?.thumbnailUrl);
  const ambientBackdrop = safePosterUrl ?? safeImageUrl;
  const polaroidCaption = active
    ? (() => {
        const firstOv =
          active.overlays.find((ov) => ov.overlayType === "caption") ?? active.overlays[0];
        const review = parseReviewOverlay(firstOv, active.caption);
        if (review) {
          const stars = `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`;
          return review.comment ? `${stars} ${review.comment}` : stars;
        }
        return (
          sanitizeCaptionText(active.caption) ||
          sanitizeCaptionText(firstOv?.text) ||
          sanitizeCaptionText(firstOv?.altText)
        );
      })()
    : "";

  // Track document visibility to freeze video & slideshow completely when hidden/locked
  const [docHidden, setDocHidden] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.hidden : false,
  );
  useEffect(() => {
    const syncVisibility = () => {
      const hidden = document.hidden;
      setDocHidden(hidden);
      document.documentElement.classList.toggle("kf-anim-paused", hidden);
      const vid = widgetVideoRef.current;
      if (vid && hidden) {
        vid.pause();
      }
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      document.documentElement.classList.remove("kf-anim-paused");
    };
  }, []);

  const shouldPlayWidgetVideo = Boolean(safeVideoUrl && hovered && !docHidden && !controlsOpen);

  // Auto-Slideshow timer (pauses smoothly on hover, hidden display, unmuted video, reply typing, or open Control Center)
  useEffect(() => {
    const sec = settings.widgetSlideshowSec;
    if (
      sec <= 0 ||
      docHidden ||
      visibleMoments.length <= 1 ||
      hovered ||
      replyOpen ||
      controlsOpen ||
      (!muted && Boolean(safeVideoUrl))
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setIndex((cur) => getNextSlideshowIndex(cur, visibleMoments.length));
    }, sec * 1000);
    return () => window.clearInterval(timer);
  }, [
    settings.widgetSlideshowSec,
    docHidden,
    visibleMoments.length,
    hovered,
    replyOpen,
    controlsOpen,
    muted,
    safeVideoUrl,
  ]);

  // Keyboard shortcuts inside Widget (Left/Right browse, R quick-reply, Esc close sheets)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (replyOpen) setReplyOpen(false);
        else if (controlsOpen) setControlsOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

      if (e.key === "ArrowRight" && visibleMoments.length > 1) {
        setIndex((i) => Math.min(visibleMoments.length - 1, i + 1));
      } else if (e.key === "ArrowLeft" && visibleMoments.length > 1) {
        setIndex((i) => Math.max(0, i - 1));
      } else if ((e.key === "r" || e.key === "R") && active && !isOwnMoment && !controlsOpen) {
        e.preventDefault();
        setReplyOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [replyOpen, controlsOpen, visibleMoments.length, active, isOwnMoment]);

  function showWidgetToast(msg: string) {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 2200);
  }

  async function handleQuickReact(emoji: string) {
    if (!client || !active) return;
    setReactFeedback(emoji);
    if (reactTimerRef.current !== null) window.clearTimeout(reactTimerRef.current);
    reactTimerRef.current = window.setTimeout(() => {
      setReactFeedback(null);
      reactTimerRef.current = null;
    }, 1080);
    try {
      await client.moments.reactToMoment(active.momentUid, emoji);
    } catch {
      // ignore widget react errors silently
    }
  }

  async function handleSendInlineReply(e: FormEvent) {
    e.preventDefault();
    const text = replyText.trim();
    if (!client || !active || !text || sendingReply) return;
    setSendingReply(true);
    try {
      await client.chat.sendMessage({
        receiverUid: active.userUid,
        momentUid: active.momentUid,
        text,
      });
      setReplyText("");
      setReplyOpen(false);
      showWidgetToast(`Đã gửi tới ${authorName} ✓`);
    } catch (err) {
      showWidgetToast(err instanceof Error ? err.message : "Gửi tin nhắn thất bại");
    } finally {
      setSendingReply(false);
    }
  }

  async function handleToggleMode() {
    const nextMode = settings.widgetMode === "desktop" ? "floating" : "desktop";
    updateSettings({ widgetMode: nextMode });
    await setWidgetMode(nextMode);
  }

  async function handleToggleLock() {
    const nextLocked = !settings.widgetLocked;
    updateSettings({ widgetLocked: nextLocked });
    await setWidgetLocked(nextLocked);
  }

  async function handleSizeChange(preset: WidgetSizePreset) {
    updateSettings({ widgetSize: preset });
    await setWidgetSize(preset);
  }

  async function handleOpenStudio() {
    await showMainAppWindow();
    await broadcastAppEvent("locket:navigate-tab", { tab: "studio" });
  }

  async function handleOpenActiveInMain() {
    await showMainAppWindow();
    await broadcastAppEvent("locket:navigate-tab", {
      tab: "feed",
      peerUid: active?.userUid ?? null,
    });
  }

  function handleWheel(e: WheelEvent<HTMLDivElement>) {
    if (controlsOpen || replyOpen || visibleMoments.length <= 1) return;
    const now = Date.now();
    if (now - wheelCooldownRef.current < 180) return;
    if (Math.abs(e.deltaY) < 8) return;
    wheelCooldownRef.current = now;
    if (e.deltaY > 0) {
      setIndex((i) => Math.min(visibleMoments.length - 1, i + 1));
    } else {
      setIndex((i) => Math.max(0, i - 1));
    }
  }

  const dragProps = settings.widgetLocked ? {} : { "data-tauri-drag-region": true };
  const isInteracting = hovered || replyOpen || controlsOpen;
  const idleOpacityClass = isInteracting
    ? "opacity-100"
    : settings.widgetIdleOpacity === 70
      ? "opacity-70"
      : settings.widgetIdleOpacity === 85
        ? "opacity-85"
        : "opacity-100";
  const zenRevealClass =
    settings.widgetZenMode && !isInteracting
      ? "opacity-0 pointer-events-none"
      : "opacity-100 pointer-events-auto";

  const visibleReactions = sizeTokens.isLarge
    ? WIDGET_LARGE_REACTIONS
    : DEFAULT_QUICK_REACTIONS.slice(0, sizeTokens.reactionLimit);
  const storyCount = Math.min(visibleMoments.length, MAX_STORY_SEGMENTS);
  const activeStorySegment =
    visibleMoments.length <= MAX_STORY_SEGMENTS
      ? index
      : Math.min(
          MAX_STORY_SEGMENTS - 1,
          Math.floor((index / Math.max(1, visibleMoments.length - 1)) * (MAX_STORY_SEGMENTS - 1)),
        );

  const isPolaroid = settings.widgetTheme === "polaroid";
  const isAmbient = settings.widgetTheme === "ambient";
  const isNoel = settings.appTheme === "noel";
  const noelCountdown = isNoel ? getNoelCountdownLabel() : null;
  const isTet = settings.appTheme === "tet";
  const tetCountdown = isTet ? getTetCountdownLabel() : null;

  return (
    <div
      onWheel={handleWheel}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="flex h-screen w-screen items-center justify-center bg-transparent p-2 select-none"
    >
      <div className={`relative h-full w-full transition-opacity duration-300 ${idleOpacityClass}`}>
        {/* Stitch-inspired snow ridge resting gently on the floating widget's top edge */}
        {isNoel ? (
          <NoelCardSnowDrift
            insetClass={
              sizeTokens.isSmall ? "inset-x-6 w-[calc(100%-48px)]" : "inset-x-8 w-[calc(100%-64px)]"
            }
            maxHeight={5.2}
            opacity={0.95}
          />
        ) : null}
        {isTet ? (
          <TetCardConfetti
            insetClass={
              sizeTokens.isSmall ? "inset-x-6 w-[calc(100%-48px)]" : "inset-x-8 w-[calc(100%-64px)]"
            }
            svgHeight={5.2}
            opacity={0.95}
          />
        ) : null}

        <div
          className={`group relative flex h-full w-full flex-col overflow-hidden ${sizeTokens.outerRadiusClass} border ${
            isNoel
              ? "border-[rgba(224,240,255,0.3)] bg-[#0c1412] shadow-[inset_0_1px_0_rgba(246,251,255,0.36),0_0_22px_rgba(184,218,250,0.12)]"
              : isTet
                ? "border-[rgba(255,201,77,0.3)] bg-[#120809] shadow-[inset_0_1px_0_rgba(255,217,122,0.36),0_0_22px_rgba(255,201,77,0.12)]"
                : "border-white/20 bg-[#0c0c10] shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]"
          }`}
        >
          {/* Ambient Glow Theme Backdrop */}
          {isAmbient && ambientBackdrop ? (
            <img
              src={ambientBackdrop}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl saturate-150"
            />
          ) : null}

          {/* Outer Frame Layout: Full-Bleed (Obsidian), Inset Glow (Ambient), or Film Mount (Polaroid) */}
          <div
            className={`relative flex h-full w-full flex-1 flex-col overflow-hidden ${
              isPolaroid
                ? isNoel
                  ? "bg-[#121e1b] p-2.5 pb-2"
                  : isTet
                    ? "bg-[#1d0f12] p-2.5 pb-2"
                    : "bg-[#141418] p-2.5 pb-2"
                : isAmbient
                  ? isNoel
                    ? "bg-[#0a1412]/42 p-2.5"
                    : isTet
                      ? "bg-[#160a0c]/42 p-2.5"
                      : "bg-black/35 p-2.5"
                  : isNoel
                    ? "bg-[#0b1311]"
                    : isTet
                      ? "bg-[#150a0c]"
                      : "bg-[#0a0a0e]"
            }`}
          >
            {isNoel && isPolaroid ? <NoelCornerFrost /> : null}
            {isTet && isPolaroid ? <TetBlossomCorner /> : null}
            {/* Media Stage */}
            <div
              className={`relative flex-1 overflow-hidden ${
                isNoel ? "bg-[#0b1311]" : isTet ? "bg-[#150a0c]" : "bg-[#0a0a0e]"
              } ${
                isPolaroid
                  ? `${sizeTokens.innerInsetRadiusClass} border ${
                      isNoel
                        ? "border-[rgba(224,240,255,0.18)]"
                        : isTet
                          ? "border-[rgba(255,201,77,0.18)]"
                          : "border-white/10"
                    } shadow-inner`
                  : isAmbient
                    ? `${sizeTokens.innerInsetRadiusClass} ring-1 ${
                        isNoel
                          ? "ring-[rgba(224,240,255,0.28)]"
                          : isTet
                            ? "ring-[rgba(255,201,77,0.28)]"
                            : "ring-white/20"
                      } shadow-[0_14px_34px_rgba(0,0,0,0.65)]`
                    : "h-full w-full"
              }`}
            >
              {/* Static Frost Corners & Warm Candlelight Garland (0 frames/sec GPU cost on transparent DWM window) */}
              {isNoel ? (
                <>
                  <NoelWidgetLights />
                  <NoelWidgetFrostCorners />
                </>
              ) : null}
              {isTet ? (
                <>
                  <TetWidgetLights />
                  <TetWidgetCornerGlow />
                </>
              ) : null}

              {authStatus === "unauthenticated" ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  <div className="relative">
                    <KeepframeLogo className="h-11 w-11 drop-shadow-md" />
                    {isNoel ? (
                      <NoelSantaHat className="absolute -right-[8px] -top-[10px] h-6 w-7 rotate-[15deg]" />
                    ) : null}
                    {isTet ? (
                      <TetFestivalCap className="absolute -right-[8px] -top-[10px] h-6 w-7 rotate-[15deg]" />
                    ) : null}
                  </div>
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Chưa đăng nhập Keepframe
                  </p>
                  <button
                    type="button"
                    onClick={() => void showMainAppWindow()}
                    className="rounded-full bg-[var(--accent-amber)] px-4 py-1.5 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)]"
                  >
                    Đăng nhập ngay
                  </button>
                </div>
              ) : active ? (
                <>
                  {safeVideoUrl ? (
                    shouldPlayWidgetVideo ? (
                      <video
                        ref={widgetVideoRef}
                        key={active.momentUid}
                        src={safeVideoUrl}
                        poster={safePosterUrl ?? undefined}
                        autoPlay
                        loop
                        muted={muted}
                        playsInline
                        onDoubleClick={() => void handleOpenActiveInMain()}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div
                        onDoubleClick={() => void handleOpenActiveInMain()}
                        className="relative h-full w-full"
                      >
                        {(safePosterUrl ?? safeImageUrl) ? (
                          <SmartMediaImage
                            src={safePosterUrl ?? safeImageUrl}
                            alt={active.caption || "Locket video preview"}
                            priority
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <video
                            key={active.momentUid}
                            src={safeVideoUrl}
                            preload="metadata"
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        )}
                        {/* Crisp static Play indicator — signals video without waking GPU decoder when idle */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
                        >
                          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/68 text-white shadow-[0_6px_20px_rgba(0,0,0,0.55)]">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </div>
                      </div>
                    )
                  ) : safeImageUrl ? (
                    <div
                      onDoubleClick={() => void handleOpenActiveInMain()}
                      className="h-full w-full"
                    >
                      <SmartMediaImage
                        src={safeImageUrl}
                        alt={active.caption || "Locket widget"}
                        priority
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ) : null}

                  {/* Subtle Top & Bottom Protective Vignettes (lighter on Polaroid) */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 ${
                      isPolaroid ? "h-14" : "h-20"
                    } bg-gradient-to-b from-black/72 via-black/22 to-transparent`}
                  />
                  {!isPolaroid ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/82 via-black/30 to-transparent"
                    />
                  ) : null}
                </>
              ) : pinnedFriendUid ? (
                <div className="flex h-full flex-col items-center justify-center gap-2.5 p-5 text-center">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                    {feedLoading ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Pin className="h-4 w-4" />
                    )}
                  </div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    {feedLoading
                      ? `Đang tải khoảnh khắc của ${pinnedFriend?.profile?.displayName ?? pinnedFriendUid.slice(0, 8)}...`
                      : `Chưa có Locket gần đây từ ${pinnedFriend?.profile?.displayName ?? pinnedFriendUid.slice(0, 8)}`}
                  </div>
                  {!feedLoading ? (
                    <button
                      type="button"
                      onClick={() => setWidgetPinnedFriend(null)}
                      className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] font-semibold text-[var(--accent-amber)] transition hover:border-[var(--border-amber)]"
                    >
                      Xem tất cả bạn bè
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <div className="relative">
                    <KeepframeLogo
                      className={`h-9 w-9 ${feedLoading ? "kf-aperture-pulse" : ""}`}
                    />
                    {isNoel ? (
                      <NoelSantaHat className="absolute -right-[7px] -top-[9px] h-5 w-6 rotate-[15deg]" />
                    ) : null}
                    {isTet ? (
                      <TetFestivalCap className="absolute -right-[7px] -top-[9px] h-5 w-6 rotate-[15deg]" />
                    ) : null}
                  </div>
                  <span>{feedLoading ? "Đang tải Locket..." : "Chưa có khoảnh khắc"}</span>
                </div>
              )}

              {/* Story Progress Segments (when multiple moments are available) */}
              {storyCount > 1 && authStatus === "authenticated" ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-4 top-1.5 z-20 flex gap-1"
                >
                  {STORY_SEG_KEYS.slice(0, storyCount).map((segKey, segIdx) => (
                    <span
                      key={segKey}
                      className={`h-[2px] flex-1 rounded-full transition-colors duration-200 ${
                        segIdx === activeStorySegment
                          ? isNoel
                            ? "bg-[var(--accent-amber)] shadow-[0_0_6px_rgba(245,185,66,0.65)]"
                            : "bg-[var(--accent-amber)]"
                          : segIdx < activeStorySegment
                            ? isNoel
                              ? "bg-[#e8f3ff]/72"
                              : "bg-white/60"
                            : "bg-white/22"
                      }`}
                    />
                  ))}
                </div>
              ) : null}

              {/* Top Floating Bar: Author Pill (Obsidian/Ambient) + Compact Zen Controls */}
              <div
                {...dragProps}
                className="absolute inset-x-2.5 top-3 z-20 flex items-center justify-between gap-1.5"
              >
                {!isPolaroid ? (
                  <button
                    type="button"
                    {...dragProps}
                    onClick={() => setControlsOpen(true)}
                    title={
                      pinnedFriendUid
                        ? "Đang ghim VIP — nhấn để đổi tùy chỉnh Widget"
                        : "Nhấn để mở tùy chỉnh Widget & Ghim VIP"
                    }
                    className={`flex min-w-0 items-center gap-2 rounded-full border py-1 pl-1 pr-2.5 text-left shadow-md transition ${
                      pinnedFriendUid
                        ? isNoel
                          ? "border-[var(--border-amber)] bg-[#0c1714]/86"
                          : isTet
                            ? "border-[var(--border-amber)] bg-[#1c0d10]/86"
                            : "border-[var(--border-amber)] bg-black/78"
                        : isNoel
                          ? "border-[rgba(224,240,255,0.24)] bg-[#0c1714]/82 hover:border-[rgba(224,240,255,0.4)]"
                          : isTet
                            ? "border-[rgba(255,201,77,0.24)] bg-[#1c0d10]/82 hover:border-[rgba(255,201,77,0.4)]"
                            : "border-white/15 bg-black/74 hover:border-white/30"
                    }`}
                  >
                    <div className="relative shrink-0">
                      {authorAvatar ? (
                        <img
                          src={authorAvatar}
                          alt={authorName}
                          referrerPolicy="no-referrer"
                          className={`${sizeTokens.avatarSizeClass} rounded-full object-cover ${
                            pinnedFriendUid
                              ? "ring-2 ring-[var(--accent-amber)]"
                              : "ring-2 ring-white/80"
                          }`}
                        />
                      ) : (
                        <div
                          className={`flex ${sizeTokens.avatarSizeClass} items-center justify-center rounded-full bg-[var(--accent-amber)] text-[11px] font-bold text-[var(--accent-ink)] ring-2 ring-white/75`}
                        >
                          {active ? (
                            authorName.slice(0, 1).toUpperCase()
                          ) : (
                            <KeepframeLogo className="h-4 w-4" />
                          )}
                        </div>
                      )}
                      {pinnedFriendUid ? (
                        <span
                          aria-label="Đã ghim VIP"
                          className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--accent-amber)] text-[var(--accent-ink)] shadow"
                        >
                          <Pin className="h-2 w-2" />
                        </span>
                      ) : null}
                      {isNoel ? (
                        <NoelSantaHat className="absolute right-0 -top-[7px] h-[16px] w-[20px] rotate-[12deg]" />
                      ) : null}
                      {isTet ? (
                        <TetFestivalCap className="absolute right-0 -top-[7px] h-[16px] w-[20px] rotate-[12deg]" />
                      ) : null}
                    </div>

                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-xs font-bold text-white">{authorName}</div>
                      {active ? (
                        <div className="flex items-center gap-1 text-[10px] font-medium text-white/80 tabular-nums">
                          <span>{formatRelativeTimeVi(active.createdAt)}</span>
                          {visibleMoments.length > 1 ? (
                            <span>
                              · {index + 1}/{visibleMoments.length}
                            </span>
                          ) : null}
                          {settings.widgetSlideshowSec > 0 ? (
                            <Play className="h-2.5 w-2.5 fill-current text-[var(--accent-amber)]" />
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </button>
                ) : (
                  <div
                    {...dragProps}
                    className="flex items-center gap-1 rounded-full border border-white/15 bg-black/74 px-2 py-0.5 text-[10px] font-medium text-white/85 tabular-nums"
                  >
                    {pinnedFriendUid ? (
                      <Pin className="h-2.5 w-2.5 text-[var(--accent-amber)]" />
                    ) : null}
                    <span>
                      {visibleMoments.length > 1
                        ? `${index + 1}/${visibleMoments.length}`
                        : formatRelativeTimeVi(active?.createdAt)}
                    </span>
                  </div>
                )}

                {/* Compact Top Action Pill (max 4 primary buttons — Zen auto-hide) */}
                <div
                  className={`flex shrink-0 items-center gap-0.5 rounded-full border p-1 transition-opacity duration-200 ${
                    isNoel
                      ? "border-[rgba(224,240,255,0.24)] bg-[#0c1714]/84"
                      : isTet
                        ? "border-[rgba(255,201,77,0.24)] bg-[#1c0d10]/84"
                        : "border-white/15 bg-black/74"
                  } ${zenRevealClass}`}
                >
                  {safeVideoUrl ? (
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      aria-label={muted ? "Bật âm thanh video" : "Tắt âm thanh video"}
                      title={muted ? "Bật âm thanh" : "Tắt âm thanh"}
                      className="rounded-full p-1 text-white/90 transition hover:bg-white/15 hover:text-white"
                    >
                      {muted ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleOpenStudio()}
                    aria-label="Đăng Locket nhanh"
                    title="Đăng Locket mới"
                    className="rounded-full p-1 text-white/90 transition hover:bg-white/15 hover:text-white"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setControlsOpen(true)}
                    aria-label="Tùy chỉnh Widget 2.0"
                    title="Tùy chỉnh Widget (Kích thước, Khung, VIP, Slideshow)"
                    className="rounded-full p-1 text-white/90 transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenActiveInMain()}
                    aria-label="Mở cửa sổ chính"
                    title="Mở Keepframe"
                    className="rounded-full p-1 text-white/90 transition hover:bg-white/15 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Caption Overlay Pill (Obsidian & Ambient modes) */}
              {active && !isPolaroid && !replyOpen ? (
                <div
                  className={`pointer-events-none absolute inset-x-3 ${
                    isInteracting || !settings.widgetZenMode ? "bottom-[54px]" : "bottom-3.5"
                  } z-10 flex justify-center transition-[bottom] duration-200`}
                >
                  <OverlayPill
                    overlays={active.overlays}
                    caption={active.caption}
                    compact={sizeTokens.compactOverlay}
                  />
                </div>
              ) : null}

              {/* Bottom Interactive Bar: Morphs smoothly between Quick Reactions and Inline Quick Reply */}
              {active && authStatus === "authenticated" ? (
                <div
                  className={`absolute inset-x-2.5 bottom-2.5 z-20 transition-opacity duration-200 ${
                    replyOpen ? "opacity-100 pointer-events-auto" : zenRevealClass
                  }`}
                >
                  {replyOpen && !isOwnMoment ? (
                    <form
                      onSubmit={(e) => void handleSendInlineReply(e)}
                      className={`locket-modal-in flex items-center gap-1.5 rounded-full border py-1 pl-3 pr-1 shadow-xl transition focus-within:border-[var(--border-amber)] focus-within:shadow-[0_0_0_1px_rgba(245,185,66,0.34)] ${
                        isNoel
                          ? "border-[rgba(224,240,255,0.28)] bg-[#0c1714]/92"
                          : isTet
                            ? "border-[rgba(255,201,77,0.28)] bg-[#1c0d10]/92"
                            : "border-white/25 bg-black/88"
                      }`}
                    >
                      <input
                        ref={replyInputRef}
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={`Nhắn nhanh cho ${authorName}...`}
                        className="min-w-0 flex-1 border-0 bg-transparent text-xs text-white placeholder:text-white/55 outline-none focus:outline-none focus-visible:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setReplyOpen(false)}
                        aria-label="Hủy trả lời nhanh"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="submit"
                        disabled={!replyText.trim() || sendingReply}
                        aria-label="Gửi tin nhắn nhanh"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-amber)] text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <div
                      className={`flex items-center justify-between gap-1 rounded-full border px-1.5 py-1 shadow-lg ${
                        isNoel
                          ? "border-[rgba(224,240,255,0.24)] bg-[#0c1714]/84"
                          : isTet
                            ? "border-[rgba(255,201,77,0.24)] bg-[#1c0d10]/84"
                            : "border-white/15 bg-black/76"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label="Ảnh mới hơn"
                        disabled={index <= 0}
                        onClick={() => setIndex((i) => Math.max(0, i - 1))}
                        className="rounded-full p-1 text-white/90 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-25"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        {visibleReactions.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void handleQuickReact(emoji)}
                            aria-label={`Thả cảm xúc ${emoji}`}
                            className={`${
                              sizeTokens.isSmall ? "text-sm" : "text-base"
                            } leading-none transition hover:scale-125 active:scale-95`}
                          >
                            {emoji}
                          </button>
                        ))}
                        {!isOwnMoment ? (
                          <button
                            type="button"
                            onClick={() => setReplyOpen(true)}
                            aria-label="Trả lời nhanh vào tin nhắn"
                            title="Trả lời nhanh (Phím R)"
                            className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-white/12 text-white transition hover:border-[var(--border-amber)] hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)]"
                          >
                            <MessageCircle className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        aria-label="Ảnh cũ hơn"
                        disabled={index >= visibleMoments.length - 1}
                        onClick={() => setIndex((i) => Math.min(visibleMoments.length - 1, i + 1))}
                        className="rounded-full p-1 text-white/90 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-25"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Animated Emoji Reaction Burst */}
              {reactFeedback ? (
                <div className="locket-emoji-pop pointer-events-none absolute inset-0 z-30 flex items-center justify-center text-6xl drop-shadow-[0_12px_28px_rgba(0,0,0,0.75)]">
                  {reactFeedback}
                </div>
              ) : null}

              {/* Compact Confirmation Toast */}
              {toastMsg ? (
                <div className="locket-modal-in pointer-events-none absolute inset-x-4 top-14 z-30 flex justify-center">
                  <span className="rounded-full border border-[var(--border-amber)] bg-black/88 px-3 py-1 text-[11px] font-semibold text-[var(--accent-amber)] shadow-lg">
                    {toastMsg}
                  </span>
                </div>
              ) : null}
            </div>

            {/* Polaroid Film Dedicated Clean Footer (Zero overlap over photo!) */}
            {isPolaroid && authStatus === "authenticated" ? (
              <div
                {...dragProps}
                className="relative z-10 mt-2 flex shrink-0 items-center justify-between gap-2 px-1"
              >
                <button
                  type="button"
                  onClick={() => setControlsOpen(true)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <div className="relative shrink-0">
                    {authorAvatar ? (
                      <img
                        src={authorAvatar}
                        alt={authorName}
                        referrerPolicy="no-referrer"
                        className={`h-6 w-6 rounded-full object-cover ${
                          pinnedFriendUid
                            ? "ring-2 ring-[var(--accent-amber)]"
                            : isNoel
                              ? "ring-1 ring-[rgba(224,240,255,0.4)]"
                              : isTet
                                ? "ring-1 ring-[rgba(255,201,77,0.4)]"
                                : "ring-1 ring-white/25"
                        }`}
                      />
                    ) : (
                      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-[10px] font-bold text-[var(--accent-amber)]">
                        {authorName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    {isNoel ? (
                      <NoelSantaHat className="absolute right-0 -top-[5.5px] h-[13px] w-[16px] rotate-[12deg]" />
                    ) : null}
                    {isTet ? (
                      <TetFestivalCap className="absolute right-0 -top-[5.5px] h-[13px] w-[16px] rotate-[12deg]" />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-[11px] font-bold text-[var(--text-primary)]">
                      {authorName}
                    </div>
                    <div className="truncate text-[10px] text-[var(--text-secondary)]">
                      {polaroidCaption || formatRelativeTimeVi(active?.createdAt)}
                    </div>
                  </div>
                </button>
                <span className="inline-flex shrink-0 items-center gap-1 font-mono-code text-[10px] text-[var(--text-muted)] tabular-nums">
                  {isNoel ? <NoelSnowflakeMark className="h-2.5 w-2.5 text-[#cfe4fc]/70" /> : null}
                  {isTet ? <TetBlossomMark className="h-2.5 w-2.5 text-[#ffe9b3]/80" /> : null}
                  <span>{formatRelativeTimeVi(active?.createdAt)}</span>
                </span>
              </div>
            ) : null}
          </div>

          {/* In-Frame Frosted Control Center (Fits cleanly inside S / M / L without ever clipping!) */}
          {controlsOpen ? (
            <dialog
              open
              aria-label="Tùy chỉnh Widget 2.0"
              className={`locket-modal-in absolute inset-2 z-40 m-0 flex h-[calc(100%-16px)] max-h-none w-[calc(100%-16px)] max-w-none flex-col overflow-hidden rounded-[22px] border p-0 text-inherit backdrop-blur-xl shadow-2xl ${
                isNoel
                  ? "border-[rgba(224,240,255,0.24)] bg-[#0f1a17]/95"
                  : isTet
                    ? "border-[rgba(255,201,77,0.24)] bg-[#221114]/95"
                    : "border-white/18 bg-[#101016]/94"
              }`}
            >
              {isNoel ? <NoelCornerFrost /> : null}
              {isTet ? <TetBlossomCorner /> : null}
              <div className="relative z-10 flex shrink-0 items-center justify-between border-b border-white/10 px-3 py-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="font-display text-xs font-bold text-[var(--accent-amber)]">
                    Widget 2.0
                  </span>
                  {noelCountdown ? (
                    <span className="inline-flex items-center gap-1 truncate rounded-full border border-[rgba(224,240,255,0.2)] bg-[rgba(224,240,255,0.08)] px-1.5 py-0.5 text-[9px] font-medium text-[#e4f0ff]">
                      <NoelSnowflakeMark className="h-2.5 w-2.5 shrink-0 text-[#d8ebff]" />
                      <span className="truncate">{noelCountdown}</span>
                    </span>
                  ) : null}
                  {tetCountdown ? (
                    <span className="inline-flex items-center gap-1 truncate rounded-full border border-[rgba(255,201,77,0.24)] bg-[rgba(255,201,77,0.1)] px-1.5 py-0.5 text-[9px] font-medium text-[#ffe9b3]">
                      <TetBlossomMark className="h-2.5 w-2.5 shrink-0 text-[#ffc94d]" />
                      <span className="truncate">{tetCountdown}</span>
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setControlsOpen(false)}
                  aria-label="Đóng tùy chỉnh Widget"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-[11px]">
                {/* VIP Friend Pin */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>Ghim người thân (VIP · {friends.length})</span>
                    {pinnedFriendUid ? (
                      <button
                        type="button"
                        onClick={() => setWidgetPinnedFriend(null)}
                        className="text-[var(--accent-amber)] normal-case hover:underline"
                      >
                        Bỏ ghim
                      </button>
                    ) : null}
                  </div>
                  {friends.length > 8 ? (
                    <input
                      type="search"
                      value={vipQuery}
                      onChange={(e) => setVipQuery(e.target.value)}
                      placeholder="Tìm tên bạn bè..."
                      aria-label="Tìm bạn bè để ghim VIP"
                      className="w-full rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[10px] text-white placeholder:text-white/45 outline-none focus:border-[var(--border-amber)]"
                    />
                  ) : null}
                  <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto pr-0.5">
                    <button
                      type="button"
                      onClick={() => setWidgetPinnedFriend(null)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                        !pinnedFriendUid
                          ? "border-[var(--border-amber)] bg-[var(--accent-amber)] text-[var(--accent-ink)]"
                          : "border-white/12 bg-white/5 text-white/80 hover:border-white/25"
                      }`}
                    >
                      {!pinnedFriendUid ? <Check className="h-2.5 w-2.5" /> : null}
                      <span>Tất cả</span>
                    </button>
                    {filteredVipFriends.map((f) => {
                      const isPinned = pinnedFriendUid === f.uid;
                      const name = f.profile?.displayName ?? f.uid.slice(0, 6);
                      return (
                        <button
                          key={f.uid}
                          type="button"
                          onClick={() => setWidgetPinnedFriend(isPinned ? null : f.uid)}
                          className={`inline-flex max-w-[130px] items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                            isPinned
                              ? "border-[var(--border-amber)] bg-[var(--accent-amber)] font-bold text-[var(--accent-ink)]"
                              : "border-white/12 bg-white/5 text-white/80 hover:border-white/25"
                          }`}
                        >
                          {isPinned ? <Pin className="h-2.5 w-2.5 shrink-0" /> : null}
                          <span className="truncate">{name}</span>
                        </button>
                      );
                    })}
                    {filteredVipFriends.length === 0 && vipQuery.trim() ? (
                      <span className="px-1 py-0.5 text-[10px] text-white/50">
                        Không tìm thấy “{vipQuery.trim()}”
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Widget Size (S / M / L) */}
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Kích thước
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: "sm", label: "Nhỏ (S)" },
                        { id: "md", label: "Vừa (M)" },
                        { id: "lg", label: "Lớn (L)" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void handleSizeChange(opt.id)}
                        className={`rounded-lg border py-1 text-center text-[10px] font-semibold transition ${
                          settings.widgetSize === opt.id
                            ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                            : "border-white/10 bg-white/5 text-white/75 hover:border-white/25"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Frame Theme */}
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Phong cách khung
                  </div>
                  <div className="grid grid-cols-3 gap-1">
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
                        className={`rounded-lg border py-1 text-center text-[10px] font-semibold transition ${
                          settings.widgetTheme === opt.id
                            ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                            : "border-white/10 bg-white/5 text-white/75 hover:border-white/25"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Slideshow & Idle Opacity */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Slideshow
                    </div>
                    <div className="grid grid-cols-4 gap-0.5">
                      {[0, 8, 15, 30].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => updateSettings({ widgetSlideshowSec: sec })}
                          className={`rounded-md border py-1 text-center font-mono-code text-[10px] transition ${
                            settings.widgetSlideshowSec === sec
                              ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] font-bold"
                              : "border-white/10 bg-white/5 text-white/70"
                          }`}
                        >
                          {sec === 0 ? "Tắt" : `${sec}s`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Độ rõ nghỉ
                    </div>
                    <div className="grid grid-cols-3 gap-0.5">
                      {([100, 85, 70] as const).map((op) => (
                        <button
                          key={op}
                          type="button"
                          onClick={() =>
                            updateSettings({ widgetIdleOpacity: op as WidgetIdleOpacity })
                          }
                          className={`rounded-md border py-1 text-center font-mono-code text-[10px] transition ${
                            settings.widgetIdleOpacity === op
                              ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] font-bold"
                              : "border-white/10 bg-white/5 text-white/70"
                          }`}
                        >
                          {op}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Zen Toggle & Window Actions */}
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
                  <span className="font-medium text-white/90">Chế độ Zen (tự ẩn nút)</span>
                  <input
                    type="checkbox"
                    aria-label="Bật tắt chế độ Zen"
                    checked={settings.widgetZenMode}
                    onChange={(e) => updateSettings({ widgetZenMode: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[var(--accent-amber)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleMode()}
                    title={
                      platform?.os === "linux" && platform.displayServer === "wayland"
                        ? "Hạn chế trên GNOME Wayland"
                        : undefined
                    }
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/6 px-2 py-1.5 font-semibold text-white/90 transition hover:border-[var(--border-amber)]"
                  >
                    {settings.widgetMode === "floating" ? (
                      <>
                        <Pin className="h-3 w-3 text-[var(--accent-amber)]" />
                        <span>Đang nổi</span>
                      </>
                    ) : (
                      <>
                        <Monitor className="h-3 w-3 text-[var(--accent-amber)]" />
                        <span>Ghim nền</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleLock()}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 font-semibold transition ${
                      settings.widgetLocked
                        ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                        : "border-white/12 bg-white/6 text-white/90 hover:border-white/25"
                    }`}
                  >
                    {settings.widgetLocked ? (
                      <>
                        <Lock className="h-3 w-3" />
                        <span>Đang khóa</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3 w-3" />
                        <span>Mở khóa</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void refreshFeed(pinnedFriendUid ?? undefined);
                      setControlsOpen(false);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/6 px-2 py-1.5 font-semibold text-white/90 transition hover:border-[var(--border-amber)]"
                  >
                    <RefreshCw className={`h-3 w-3 ${feedLoading ? "animate-spin" : ""}`} />
                    <span>Đồng bộ</span>
                  </button>

                  {!settings.widgetLocked ? (
                    <button
                      type="button"
                      onClick={() => {
                        setControlsOpen(false);
                        void toggleDesktopWidget(false);
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-red-500/30 bg-[var(--danger-soft)] px-2 py-1.5 font-semibold text-[var(--danger)] transition hover:bg-red-500/25"
                    >
                      <X className="h-3 w-3" />
                      <span>Ẩn Widget</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setControlsOpen(false)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/6 px-2 py-1.5 font-semibold text-white/90"
                    >
                      <span>Xong</span>
                    </button>
                  )}
                </div>
              </div>
            </dialog>
          ) : null}
        </div>
      </div>
    </div>
  );
}
