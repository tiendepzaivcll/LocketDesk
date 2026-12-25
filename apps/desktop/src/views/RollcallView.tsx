import {
  DEFAULT_QUICK_REACTIONS,
  type RollcallPost,
  compareIsoWeeks,
  getIsoWeekDateRange,
  getIsoWeekInfo,
  shiftIsoWeek,
} from "@keepframe/core";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Heart,
  MapPin,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  NoelCardSnowDrift,
  NoelCornerFrost,
  NoelSnowflakeMark,
} from "../components/NoelDecorations.tsx";
import { SmartMediaImage } from "../components/SmartMediaImage.tsx";
import {
  TetBlossomCorner,
  TetBlossomMark,
  TetCardConfetti,
} from "../components/TetDecorations.tsx";
import { useToast } from "../components/ToastProvider.tsx";
import { loadCachedRollcall, saveCachedRollcall } from "../lib/cache-db.ts";
import { useLocket } from "../lib/client-context.tsx";
import { formatRelativeTimeVi, sanitizeTrustedMediaUrl } from "../lib/media-utils.ts";

const MAX_PAST_WEEKS = 12;
const ROLLCALL_SKELETONS = ["rc-sk-1", "rc-sk-2", "rc-sk-3"];

function formatShortDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function RollcallView() {
  const { client, uid, settings } = useLocket();
  const isNoel = settings.appTheme === "noel";
  const isTet = settings.appTheme === "tet";
  const globalToast = useToast();
  const currentIso = useMemo(() => getIsoWeekInfo(), []);
  const earliestIso = useMemo(
    () => shiftIsoWeek(currentIso.isoYear, currentIso.isoWeek, -MAX_PAST_WEEKS),
    [currentIso],
  );
  const recentWeekPills = useMemo(
    () =>
      [0, -1, -2, -3, -4, -5].map((delta) => ({
        delta,
        info: shiftIsoWeek(currentIso.isoYear, currentIso.isoWeek, delta),
      })),
    [currentIso],
  );

  const [weekInfo, setWeekInfo] = useState(currentIso);
  const [posts, setPosts] = useState<RollcallPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [itemIndexByPost, setItemIndexByPost] = useState<Record<string, number>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const requestGenRef = useRef(0);

  const isCurrentWeek = compareIsoWeeks(weekInfo, currentIso) === 0;
  const canGoPrev = compareIsoWeeks(weekInfo, earliestIso) > 0;
  const canGoNext = compareIsoWeeks(weekInfo, currentIso) < 0;

  const weekRangeLabel = useMemo(() => {
    const { start, end } = getIsoWeekDateRange(weekInfo.isoYear, weekInfo.isoWeek);
    return `Tuần ${weekInfo.isoWeek} · ${formatShortDate(start)} – ${formatShortDate(end)}/${end.getFullYear()}`;
  }, [weekInfo.isoYear, weekInfo.isoWeek]);

  const loadRollcall = useCallback(
    async (forceRefresh = false) => {
      if (!client) return;
      const gen = ++requestGenRef.current;
      setErrorMsg(null);

      // Instant 0ms hydration from Dexie Rollcall cache
      let hadCache = false;
      if (uid && !forceRefresh) {
        const cached = await loadCachedRollcall(uid, weekInfo.isoYear, weekInfo.isoWeek).catch(
          () => null,
        );
        if (gen !== requestGenRef.current) return;
        if (cached) {
          hadCache = true;
          setPosts(cached);
        }
      }
      if (!hadCache) {
        setLoading(true);
      }

      try {
        const res = await client.moments.getRollcallPosts({
          weekOfYear: weekInfo.isoWeek,
          year: weekInfo.isoYear,
          source: "banner",
          forceRefresh,
        });
        if (gen !== requestGenRef.current) return;
        setPosts(res.posts);
        if (uid) {
          void saveCachedRollcall(uid, weekInfo.isoYear, weekInfo.isoWeek, res.posts);
        }
      } catch (err) {
        if (gen !== requestGenRef.current) return;
        if (!hadCache) setPosts([]);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Máy chủ Rollcall hiện đang tạm bận. Vui lòng thử lại sau.",
        );
      } finally {
        if (gen === requestGenRef.current) {
          setLoading(false);
        }
      }
    },
    [client, uid, weekInfo.isoWeek, weekInfo.isoYear],
  );

  useEffect(() => {
    void loadRollcall(false);
  }, [loadRollcall]);

  useEffect(() => {
    const onManualSync = () => {
      void loadRollcall(true);
    };
    window.addEventListener("locket:manual-sync", onManualSync);
    return () => {
      window.removeEventListener("locket:manual-sync", onManualSync);
    };
  }, [loadRollcall]);

  function showToast(msg: string) {
    globalToast.info(msg, 2600);
  }

  function shiftWeek(delta: number) {
    setWeekInfo((prev) => {
      const candidate = shiftIsoWeek(prev.isoYear, prev.isoWeek, delta);
      if (compareIsoWeeks(candidate, currentIso) > 0) return currentIso;
      if (compareIsoWeeks(candidate, earliestIso) < 0) return earliestIso;
      return candidate;
    });
  }

  async function handleReact(post: RollcallPost, itemUid: string, emoji: string) {
    if (!client) return;
    const key = `react:${post.uid}:${emoji}`;
    setBusyActionId(key);
    try {
      await client.moments.postRollcallReaction({
        postUid: post.uid,
        postUserUid: post.userUid,
        postItemUid: itemUid,
        reaction: emoji,
      });
      showToast(`Đã thả ${emoji} vào Rollcall!`);
      await loadRollcall(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Thả cảm xúc thất bại");
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleComment(e: FormEvent, post: RollcallPost, itemUid: string) {
    e.preventDefault();
    const text = (commentDrafts[post.uid] ?? "").trim();
    if (!client || !text) return;
    const key = `comment:${post.uid}`;
    setBusyActionId(key);
    try {
      await client.moments.postRollcallComment({
        postUid: post.uid,
        postUserUid: post.userUid,
        postItemUid: itemUid,
        body: text,
      });
      setCommentDrafts((prev) => ({ ...prev, [post.uid]: "" }));
      showToast("Đã gửi bình luận Rollcall!");
      await loadRollcall(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gửi bình luận thất bại");
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleToggleCommentLike(post: RollcallPost, commentId: string, liked: boolean) {
    if (!client || !commentId) return;
    const key = `like:${commentId}`;
    setBusyActionId(key);
    try {
      await client.moments.likeRollcallComment({
        postUid: post.uid,
        postUserUid: post.userUid,
        commentId,
        like: !liked,
      });
      await loadRollcall(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể cập nhật lượt thích");
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleDeleteRollcall(post: RollcallPost) {
    if (!client || !uid || post.userUid !== uid) return;
    setBusyActionId(`del:${post.uid}`);
    try {
      await client.moments.deleteRollcall(post.uid);
      setPosts((prev) => prev.filter((p) => p.uid !== post.uid));
      showToast("Đã xóa bài Rollcall.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể xóa bài Rollcall");
    } finally {
      setBusyActionId(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 md:p-6">
      {/* Header & Bounded Week Switcher */}
      <div className="relative">
        {isNoel ? (
          <NoelCardSnowDrift insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.9} />
        ) : null}
        {isTet ? (
          <TetCardConfetti insetClass="inset-x-6 w-[calc(100%-48px)]" svgHeight={6} opacity={0.9} />
        ) : null}
        <header className="kf-surface relative space-y-3 overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4">
          {isNoel ? <NoelCornerFrost /> : null}
          {isTet ? <TetBlossomCorner /> : null}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-base font-bold text-[var(--text-primary)]">
                    Rollcall Hàng Tuần
                  </h1>
                  {isCurrentWeek ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-amber)]">
                      {isNoel ? <NoelSnowflakeMark className="h-2.5 w-2.5" /> : null}
                      {isTet ? <TetBlossomMark className="h-2.5 w-2.5" /> : null}
                      <span>Tuần hiện tại</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setWeekInfo(currentIso)}
                      className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)]"
                    >
                      Về tuần hiện tại
                    </button>
                  )}
                </div>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span>{weekRangeLabel}</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span>{posts.length} bài đăng</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-1">
                <button
                  type="button"
                  onClick={() => shiftWeek(-1)}
                  disabled={!canGoPrev || loading}
                  aria-label="Tuần trước"
                  title={
                    canGoPrev
                      ? "Xem tuần trước"
                      : `Giới hạn xem tối đa ${MAX_PAST_WEEKS} tuần gần nhất`
                  }
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)] disabled:opacity-45"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-3 font-mono-code text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                  W{String(weekInfo.isoWeek).padStart(2, "0")} / {weekInfo.isoYear}
                </span>
                <button
                  type="button"
                  onClick={() => shiftWeek(1)}
                  disabled={!canGoNext || loading}
                  aria-label="Tuần sau"
                  title={canGoNext ? "Xem tuần sau" : "Đang ở tuần mới nhất"}
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)] disabled:opacity-45"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => void loadRollcall(true)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin text-[var(--accent-amber)]" : ""}`}
                />
                <span>{loading ? "Đang tải..." : "Tải lại"}</span>
              </button>
            </div>
          </div>

          {/* Interactive Week Timeline Scrubber */}
          <div className="kf-no-scrollbar relative z-10 flex items-center gap-1.5 overflow-x-auto border-t border-[var(--border-hairline)] pt-3">
            {recentWeekPills.map(({ delta, info }) => {
              const selected =
                info.isoYear === weekInfo.isoYear && info.isoWeek === weekInfo.isoWeek;
              return (
                <button
                  key={`${info.isoYear}-${info.isoWeek}`}
                  type="button"
                  onClick={() => setWeekInfo(info)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition tabular-nums ${
                    selected
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber)] text-[var(--accent-ink)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {delta === 0
                    ? `Tuần này (W${String(info.isoWeek).padStart(2, "0")})`
                    : delta === -1
                      ? `Tuần trước (W${String(info.isoWeek).padStart(2, "0")})`
                      : `W${String(info.isoWeek).padStart(2, "0")} · ${info.isoYear}`}
                </button>
              );
            })}
          </div>
        </header>
      </div>

      {errorMsg ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/35 bg-[var(--danger-soft)] p-4 text-xs text-[var(--danger)]">
          <div className="space-y-0.5">
            <div className="font-semibold">Không thể tải Rollcall cho tuần này</div>
            <div className="text-[var(--text-secondary)]">{errorMsg}</div>
          </div>
          <button
            type="button"
            onClick={() => void loadRollcall(true)}
            disabled={loading}
            className="rounded-xl border border-[var(--border-amber)] bg-[var(--bg-surface)] px-3.5 py-1.5 font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)]"
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {loading && posts.length === 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {ROLLCALL_SKELETONS.map((sk) => (
            <div
              key={sk}
              aria-hidden="true"
              className="flex flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex items-center gap-2.5">
                <div className="kf-shimmer h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <div className="kf-shimmer h-3 w-28 rounded" />
                  <div className="kf-shimmer h-2.5 w-16 rounded" />
                </div>
              </div>
              <div className="kf-shimmer aspect-square w-full rounded-2xl" />
              <div className="kf-shimmer h-9 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 && !errorMsg ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-elevated)] text-[var(--accent-amber)]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="font-display text-sm font-bold text-[var(--text-primary)]">
            Chưa có bài Rollcall nào trong tuần {weekInfo.isoWeek}
          </div>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {canGoPrev
              ? "Bạn bè chưa chia sẻ tổng kết ảnh tuần này, hoặc bấm mũi tên trái để xem các tuần trước."
              : "Không có bài đăng nào được tìm thấy trong mốc thời gian này."}
          </p>
          {canGoPrev ? (
            <button
              type="button"
              onClick={() => shiftWeek(-1)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Xem tuần trước</span>
            </button>
          ) : null}
        </div>
      ) : posts.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {posts.map((post) => {
            const idx = Math.min(
              Math.max(0, itemIndexByPost[post.uid] ?? 0),
              Math.max(0, post.items.length - 1),
            );
            const activeItem = post.items[idx];
            const imageUrl = sanitizeTrustedMediaUrl(
              activeItem?.mainUrl ?? activeItem?.thumbnailUrl,
            );
            const authorAvatar = sanitizeTrustedMediaUrl(post.author?.profilePictureUrl);
            const authorName = post.author?.displayName ?? post.userUid;
            const isOwnPost = Boolean(uid && post.userUid === uid);
            const draft = (commentDrafts[post.uid] ?? "").trim();

            return (
              <article
                key={post.uid}
                className="kf-surface flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4 transition hover:border-[var(--border-strong)]"
              >
                <div className="space-y-3">
                  {/* Author bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {authorAvatar ? (
                        <img
                          src={authorAvatar}
                          alt={authorName}
                          className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-hairline)] object-cover"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-amber-soft)] text-xs font-bold text-[var(--accent-amber)]">
                          {authorName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[var(--text-primary)]">
                          {authorName}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] tabular-nums">
                          {formatRelativeTimeVi(post.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {post.items.length > 1 ? (
                        <span className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                          {idx + 1}/{post.items.length}
                        </span>
                      ) : null}
                      {isOwnPost ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteRollcall(post)}
                          disabled={busyActionId === `del:${post.uid}`}
                          aria-label="Xóa bài Rollcall"
                          className="rounded-lg border border-red-500/30 bg-[var(--danger-soft)] p-1.5 text-[var(--danger)] transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Photo carousel */}
                  <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-black">
                    {imageUrl ? (
                      <SmartMediaImage
                        src={imageUrl}
                        alt={`Rollcall của ${authorName}`}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
                        Không có ảnh
                      </div>
                    )}

                    {activeItem?.locationName ? (
                      <div className="absolute left-2.5 top-2.5 inline-flex max-w-[85%] items-center gap-1.5 rounded-full border border-white/15 bg-black/78 px-2.5 py-1 text-xs font-medium text-white">
                        <MapPin className="h-3 w-3 shrink-0 text-[var(--accent-amber)]" />
                        <span className="truncate">{activeItem.locationName}</span>
                      </div>
                    ) : null}

                    {activeItem && activeItem.reactions.length > 0 ? (
                      <div className="absolute bottom-2.5 left-2.5 flex flex-wrap gap-1 rounded-full border border-white/15 bg-black/78 px-2.5 py-1 text-xs">
                        {activeItem.reactions.slice(0, 6).map((r, ri) => (
                          <span key={`${r.uid}-${ri}`}>{r.reaction}</span>
                        ))}
                      </div>
                    ) : null}

                    {post.items.length > 1 ? (
                      <>
                        <button
                          type="button"
                          aria-label="Ảnh Rollcall trước"
                          disabled={idx <= 0}
                          onClick={() =>
                            setItemIndexByPost((prev) => ({
                              ...prev,
                              [post.uid]: Math.max(0, idx - 1),
                            }))
                          }
                          className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/76 text-white transition hover:bg-black/90 disabled:opacity-25"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Ảnh Rollcall tiếp"
                          disabled={idx >= post.items.length - 1}
                          onClick={() =>
                            setItemIndexByPost((prev) => ({
                              ...prev,
                              [post.uid]: Math.min(post.items.length - 1, idx + 1),
                            }))
                          }
                          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/76 text-white transition hover:bg-black/90 disabled:opacity-25"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </>
                    ) : null}
                  </div>

                  {/* Quick Reaction Row */}
                  {activeItem ? (
                    <div className="flex items-center gap-1.5">
                      {DEFAULT_QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          disabled={busyActionId !== null}
                          onClick={() => void handleReact(post, activeItem.uid, emoji)}
                          className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-sm transition hover:-translate-y-0.5 hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {/* Comments */}
                  {post.comments.length > 0 ? (
                    <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 p-2.5 text-xs">
                      {post.comments.map((c) => {
                        const liked = Boolean(uid && c.likes.includes(uid));
                        return (
                          <div
                            key={c.uid || c.body}
                            className="flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 break-words">
                              <span className="font-semibold text-[var(--accent-amber)]">
                                {c.author?.displayName ?? c.userUid.slice(0, 6)}:
                              </span>{" "}
                              <span className="text-[var(--text-primary)]">{c.body}</span>
                            </div>
                            {c.uid ? (
                              <button
                                type="button"
                                onClick={() => void handleToggleCommentLike(post, c.uid, liked)}
                                aria-label={liked ? "Bỏ thích bình luận" : "Thích bình luận"}
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] transition ${
                                  liked
                                    ? "text-[var(--accent-amber)]"
                                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                <Heart className={`h-3 w-3 ${liked ? "fill-current" : ""}`} />
                                {c.likes.length > 0 ? (
                                  <span className="tabular-nums">{c.likes.length}</span>
                                ) : null}
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {/* Add Comment */}
                {activeItem ? (
                  <form
                    onSubmit={(e) => void handleComment(e, post, activeItem.uid)}
                    className="flex gap-2 border-t border-[var(--border-hairline)] pt-3"
                  >
                    <input
                      type="text"
                      value={commentDrafts[post.uid] ?? ""}
                      onChange={(e) =>
                        setCommentDrafts((prev) => ({ ...prev, [post.uid]: e.target.value }))
                      }
                      placeholder="Bình luận Rollcall..."
                      className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Gửi bình luận Rollcall"
                      disabled={!draft || busyActionId === `comment:${post.uid}`}
                      className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--accent-amber)] px-3 py-1.5 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
