import {
  type FriendRecord,
  type MomentItem,
  type MomentViewsResult,
  OFFICIAL_REACTION_EMOJIS,
  type UserProfile,
  parseReviewOverlay,
  sanitizeCaptionText,
} from "@keepframe/core";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileArchive,
  Heart,
  Maximize2,
  Play,
  Send,
  Share2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  type FormEvent,
  type RefObject,
  type WheelEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { OverlayPill } from "../components/OverlayPill.tsx";
import { SmartMediaImage } from "../components/SmartMediaImage.tsx";
import {
  TetBlossomCorner,
  TetBlossomMark,
  TetCardConfetti,
  TetFiligreeCorners,
} from "../components/TetDecorations.tsx";
import { useToast } from "../components/ToastProvider.tsx";
import { type FeedLayoutMode, useLocket } from "../lib/client-context.tsx";
import { prefetchAdjacentMoments, useCachedMediaUrl } from "../lib/media-cache.ts";
import {
  formatDateTimeFull,
  formatRelativeTimeVi,
  sanitizeTrustedMediaUrl,
  toValidDate,
} from "../lib/media-utils.ts";
import {
  type BulkExportMomentEntry,
  type BulkExportProgressPayload,
  exportMomentsArchive,
  isTauriRuntime,
  saveMediaToDisk,
  subscribeAppEvent,
} from "../lib/runtime.ts";

interface FeedViewProps {
  initialFriendUid?: string | null;
  isActive?: boolean;
}

const SKELETON_KEYS = ["sk1", "sk2", "sk3", "sk4", "sk5", "sk6", "sk7", "sk8"];
const RECENT_24H_MS = 24 * 60 * 60 * 1000;

function getDateBucketLabel(dateInput: Date | string | number | null | undefined): string {
  const date = toValidDate(dateInput);
  if (!date) return "Gần đây";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfItem) / 86_400_000);
  if (diffDays <= 0) return "Hôm nay";
  if (diffDays === 1) return "Hôm qua";
  if (diffDays < 7) return "Tuần này";
  return `${date.getDate().toString().padStart(2, "0")}/${(date.getMonth() + 1).toString().padStart(2, "0")}/${date.getFullYear()}`;
}

function getDisplayCaption(m: MomentItem): string {
  const firstCaptionOverlay =
    m.overlays.find((ov) => ov.overlayType === "caption") ?? m.overlays[0];
  const review = parseReviewOverlay(firstCaptionOverlay, m.caption);
  if (review) {
    const stars = `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`;
    return review.comment ? `${stars} ${review.comment}` : stars;
  }
  return (
    sanitizeCaptionText(m.caption) ||
    sanitizeCaptionText(firstCaptionOverlay?.text) ||
    sanitizeCaptionText(firstCaptionOverlay?.altText)
  );
}

interface MomentGridCardProps {
  moment: MomentItem;
  index: number;
  active: boolean;
  onSelect: (idx: number) => void;
  onQuickHeart: (moment: MomentItem) => void;
  onQuickSave: (moment: MomentItem) => void;
}

const MomentGridCard = memo(function MomentGridCard({
  moment: m,
  index: idx,
  active,
  onSelect,
  onQuickHeart,
  onQuickSave,
}: MomentGridCardProps) {
  const cardCaption = getDisplayCaption(m);
  const relative = formatRelativeTimeVi(m.createdAt);
  const safeThumbUrl = sanitizeTrustedMediaUrl(m.thumbnailUrl ?? m.imageUrl);

  return (
    <div
      className={`kf-grid-card group relative aspect-square w-full overflow-hidden rounded-2xl border bg-[var(--bg-surface)] transition duration-200 ${
        active
          ? "border-[var(--accent-amber)] ring-2 ring-[var(--accent-amber)]/45 shadow-[0_12px_30px_rgba(255,184,0,0.18)]"
          : "border-[var(--border-hairline)] hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.45)]"
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(idx)}
        className="relative block h-full w-full text-left"
      >
        {safeThumbUrl ? (
          <SmartMediaImage
            src={safeThumbUrl}
            alt={cardCaption || "Locket thumbnail"}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : null}

        <span className="absolute left-2 top-2 rounded-full border border-white/10 bg-black/74 px-2 py-0.5 text-[11px] font-medium text-white/92 tabular-nums">
          {relative}
        </span>

        {m.videoUrl ? (
          <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-black/76 text-white transition group-hover:opacity-0">
            <Play className="h-3 w-3 fill-current" />
          </span>
        ) : null}

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-2.5 pt-7">
          <div className="truncate text-xs font-semibold text-white">
            {m.author?.displayName ?? m.userUid.slice(0, 8)}
          </div>
          {cardCaption ? <div className="truncate text-xs text-white/85">{cardCaption}</div> : null}
        </div>
      </button>

      {/* Subtle Hover Quick Actions (non-nested sibling controls) */}
      <div className="pointer-events-none absolute right-2 top-2 z-10 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
        <button
          type="button"
          onClick={() => onQuickHeart(m)}
          aria-label="Thả tim nhanh"
          title="Thả tim ❤️"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/78 text-white transition hover:scale-105 hover:border-[var(--accent-amber)] hover:text-[var(--accent-amber)]"
        >
          <Heart className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onQuickSave(m)}
          aria-label="Lưu ảnh hoặc video về máy"
          title="Lưu về máy"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/78 text-white transition hover:scale-105 hover:border-[var(--accent-amber)] hover:text-[var(--accent-amber)]"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
});

interface MomentMediaFrameProps {
  moment: MomentItem;
  muted: boolean;
  onToggleMute: () => void;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onOpenLightbox?: () => void;
  maxWidthClass?: string;
  positionLabel?: string;
  showAmbientBackdrop?: boolean;
  burstEmoji?: string | null;
  videoRef?: RefObject<HTMLVideoElement | null>;
}

function MomentMediaFrame({
  moment,
  muted,
  onToggleMute,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onOpenLightbox,
  maxWidthClass = "max-w-[340px]",
  positionLabel,
  showAmbientBackdrop = false,
  burstEmoji = null,
  videoRef,
}: MomentMediaFrameProps) {
  const [zoomedMomentUid, setZoomedMomentUid] = useState<string | null>(null);
  const zoomed = zoomedMomentUid === moment.momentUid;
  const toggleZoom = () =>
    setZoomedMomentUid((cur) => (cur === moment.momentUid ? null : moment.momentUid));
  const rawSafeVideoUrl = sanitizeTrustedMediaUrl(moment.videoUrl);
  const safeVideoUrl = useCachedMediaUrl(rawSafeVideoUrl) ?? rawSafeVideoUrl;
  const safeThumbUrl = sanitizeTrustedMediaUrl(moment.thumbnailUrl);
  const safeImageUrl = sanitizeTrustedMediaUrl(moment.imageUrl ?? moment.thumbnailUrl);
  const safeAuthorAvatar = sanitizeTrustedMediaUrl(moment.author?.profilePictureUrl);
  const backdropUrl = safeThumbUrl ?? safeImageUrl;

  const frame = (
    <div
      className={`relative z-10 mx-auto aspect-square w-full ${maxWidthClass} overflow-hidden rounded-[var(--radius-frame)] bg-[var(--bg-media-stage)] ring-1 ring-[var(--border-strong)] shadow-[0_22px_54px_rgba(0,0,0,0.68)]`}
    >
      {safeVideoUrl ? (
        <video
          ref={videoRef}
          key={moment.momentUid}
          src={safeVideoUrl}
          poster={safeThumbUrl ?? undefined}
          autoPlay
          loop
          muted={muted}
          playsInline
          onDoubleClick={onOpenLightbox}
          className="h-full w-full object-cover"
        />
      ) : safeImageUrl ? (
        <div onDoubleClick={onOpenLightbox ?? toggleZoom} className="h-full w-full overflow-hidden">
          <SmartMediaImage
            src={safeImageUrl}
            alt={getDisplayCaption(moment) || "Locket moment"}
            priority
            className={`h-full w-full object-cover transition-transform duration-300 ease-out ${
              zoomed ? "scale-[1.75] cursor-zoom-out" : "scale-100"
            }`}
          />
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-[var(--text-muted)]">
          Không có media
        </div>
      )}

      {/* Floating Burst Emoji Feedback */}
      {burstEmoji ? (
        <div
          key={`${moment.momentUid}-${burstEmoji}`}
          aria-hidden="true"
          className="locket-emoji-pop pointer-events-none absolute inset-0 z-30 flex items-center justify-center text-6xl drop-shadow-[0_12px_24px_rgba(0,0,0,0.65)]"
        >
          {burstEmoji}
        </div>
      ) : null}

      {/* Top author & control bar */}
      <div className="absolute inset-x-3 top-3 z-20 flex items-center justify-between gap-2">
        <div className="inline-flex min-w-0 items-center gap-2 rounded-full border border-white/15 bg-black/78 px-2.5 py-1">
          {safeAuthorAvatar ? (
            <img
              src={safeAuthorAvatar}
              alt={moment.author?.displayName ?? moment.userUid}
              className="h-5 w-5 shrink-0 rounded-full object-cover"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          ) : null}
          <span className="truncate text-xs font-semibold text-white">
            {moment.author?.displayName ?? moment.userUid}
          </span>
          <span className="shrink-0 text-xs text-white/80 tabular-nums">
            · {formatRelativeTimeVi(moment.createdAt)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {positionLabel ? (
            <span className="rounded-full border border-white/15 bg-black/78 px-2 py-0.5 font-mono-code text-[11px] font-medium text-white/90 tabular-nums">
              {positionLabel}
            </span>
          ) : null}

          {safeVideoUrl ? (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? "Bật âm thanh" : "Tắt âm thanh"}
              title={muted ? "Bật âm thanh (M)" : "Tắt âm thanh (M)"}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/78 text-white transition hover:bg-black/92"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          ) : safeImageUrl && !onOpenLightbox ? (
            <button
              type="button"
              onClick={toggleZoom}
              aria-label={zoomed ? "Thu nhỏ ảnh" : "Phóng to chi tiết ảnh"}
              title={zoomed ? "Thu nhỏ ảnh" : "Phóng to ảnh (1.75×)"}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/78 text-white transition hover:border-[var(--accent-amber)] hover:text-[var(--accent-amber)]"
            >
              {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
            </button>
          ) : null}

          {onOpenLightbox ? (
            <button
              type="button"
              onClick={onOpenLightbox}
              aria-label="Phóng to ảnh hoặc video"
              title="Mở rạp xem ảnh toàn màn hình"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/78 text-white transition hover:border-[var(--accent-amber)] hover:text-[var(--accent-amber)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Bottom Caption / Overlay Pill */}
      <div className="pointer-events-none absolute inset-x-3 bottom-4 z-20 flex justify-center">
        <OverlayPill overlays={moment.overlays} caption={moment.caption} />
      </div>

      {/* Prev / Next Navigation Buttons */}
      <button
        type="button"
        aria-label="Ảnh mới hơn"
        disabled={!canPrev}
        onClick={onPrev}
        className="absolute left-2.5 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/72 text-white transition hover:scale-105 hover:bg-black/90 disabled:cursor-not-allowed disabled:opacity-25"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label="Ảnh tiếp theo"
        disabled={!canNext}
        onClick={onNext}
        className="absolute right-2.5 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/72 text-white transition hover:scale-105 hover:bg-black/90 disabled:cursor-not-allowed disabled:opacity-25"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );

  if (!showAmbientBackdrop) {
    return frame;
  }

  return (
    <div className="relative flex w-full items-center justify-center overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-media-stage)] p-3.5 sm:p-5 lg:h-full">
      {backdropUrl ? (
        <SmartMediaImage
          src={backdropUrl}
          alt=""
          showShimmer={false}
          wrapperClassName="pointer-events-none !absolute inset-0"
          className="h-full w-full scale-125 object-cover opacity-32 blur-2xl saturate-150"
        />
      ) : null}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_32%,var(--media-vignette)_100%)]"
      />
      {frame}
    </div>
  );
}

interface MomentDetailPanelProps {
  moment: MomentItem;
  isOwnMoment: boolean;
  friends: FriendRecord[];
  friendMap: Map<string, UserProfile | null>;
  viewsPanel: MomentViewsResult | null;
  viewsLoading: boolean;
  replyText: string;
  sendingReply: boolean;
  lastReactedEmoji: string | null;
  onReplyTextChange: (val: string) => void;
  onSubmitReply: (e: FormEvent) => void;
  onReact: (emoji: string) => void;
  onSaveMedia: () => void;
  onLoadViews: () => void;
  onDeleteMoment: () => void;
  confirmDelete: boolean;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  shareOpen: boolean;
  onToggleShare: () => void;
  onShareToFriend: (friendUid: string, friendName: string) => void;
  onCloseModal?: () => void;
  toast: string | null;
  compact?: boolean;
}

function MomentDetailPanel({
  moment,
  isOwnMoment,
  friends,
  friendMap,
  viewsPanel,
  viewsLoading,
  replyText,
  sendingReply,
  lastReactedEmoji,
  onReplyTextChange,
  onSubmitReply,
  onReact,
  onSaveMedia,
  onLoadViews,
  onDeleteMoment,
  confirmDelete,
  onRequestDelete,
  onCancelDelete,
  shareOpen,
  onToggleShare,
  onShareToFriend,
  onCloseModal,
  toast,
  compact = false,
}: MomentDetailPanelProps) {
  const authorName = moment.author?.displayName ?? moment.userUid;
  const safeAuthorAvatar = sanitizeTrustedMediaUrl(moment.author?.profilePictureUrl);
  const displayCaption = getDisplayCaption(moment);
  const canSubmitReply = Boolean(replyText.trim()) && !sendingReply;

  return (
    <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
      {/* Top Header: Author Avatar + Meta + Close */}
      <div className="space-y-3 border-b border-[var(--border-hairline)] pb-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {safeAuthorAvatar ? (
              <img
                src={safeAuthorAvatar}
                alt={authorName}
                className="h-11 w-11 shrink-0 rounded-full border border-[var(--border-strong)] object-cover shadow-sm"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-sm font-bold text-[var(--accent-amber)]">
                {authorName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate font-display text-base font-bold text-[var(--text-primary)]">
                {authorName}
              </div>
              <div className="truncate text-xs text-[var(--text-secondary)] tabular-nums">
                {moment.author?.username ? `@${moment.author.username} · ` : ""}
                {formatDateTimeFull(moment.createdAt)}
              </div>
            </div>
          </div>

          {onCloseModal ? (
            <button
              type="button"
              onClick={onCloseModal}
              aria-label="Đóng cửa sổ xem ảnh"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleShare}
            aria-label="Chia sẻ Locket vào Tin nhắn"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              shareOpen
                ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Chia sẻ</span>
          </button>

          <button
            type="button"
            onClick={onSaveMedia}
            aria-label="Lưu ảnh hoặc video về máy"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Lưu về máy</span>
          </button>

          {isOwnMoment ? (
            <>
              <button
                type="button"
                onClick={onLoadViews}
                disabled={viewsLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)]"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{viewsLoading ? "Đang tải..." : "Lượt xem"}</span>
              </button>
              {confirmDelete ? (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/45 bg-[var(--danger-soft)] px-2 py-1">
                  <button
                    type="button"
                    onClick={onDeleteMoment}
                    className="rounded-lg bg-red-500 px-2 py-0.5 text-xs font-bold text-white transition hover:bg-red-600"
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    onClick={onCancelDelete}
                    className="rounded-lg px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onRequestDelete}
                  aria-label="Xóa khoảnh khắc"
                  className="inline-flex items-center gap-1 rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--danger)] transition hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa</span>
                </button>
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* Middle Body: Caption + Optional Drawers + Tactile Reaction Dock */}
      <div className="flex flex-1 flex-col justify-center gap-3.5">
        {displayCaption ? (
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75 px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text-primary)]">
            {displayCaption}
          </div>
        ) : null}

        {/* Quick Share-to-Friend Chat Picker */}
        {shareOpen ? (
          <div className="space-y-2 rounded-2xl border border-[var(--border-amber)] bg-[var(--bg-canvas)] p-3 text-xs">
            <div className="font-semibold text-[var(--accent-amber)]">
              Chia sẻ khoảnh khắc này vào Tin nhắn
            </div>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {friends.length === 0 ? (
                <span className="text-[var(--text-muted)]">Chưa có danh sách bạn bè.</span>
              ) : (
                friends.map((f) => {
                  const name = f.profile?.displayName ?? f.uid.slice(0, 8);
                  const safeFriendAvatar = sanitizeTrustedMediaUrl(f.profile?.profilePictureUrl);
                  return (
                    <button
                      key={f.uid}
                      type="button"
                      onClick={() => onShareToFriend(f.uid, name)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)]"
                    >
                      {safeFriendAvatar ? (
                        <img
                          src={safeFriendAvatar}
                          alt={name}
                          className="h-4 w-4 rounded-full object-cover"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <span>{name}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : null}

        {/* Own Moment Viewers / Reactions Drawer */}
        {viewsPanel ? (
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
            <div className="font-semibold text-[var(--accent-amber)] tabular-nums">
              Lượt xem: {viewsPanel.count} · Cảm xúc: {viewsPanel.reactions.length}
            </div>

            {viewsPanel.reactions.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {viewsPanel.reactions.map((r, i) => {
                  const fp = friendMap.get(r.userUid);
                  const safeReactionAvatar = sanitizeTrustedMediaUrl(fp?.profilePictureUrl);
                  return (
                    <span
                      key={`${r.userUid}-${i}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1"
                    >
                      <span>{r.emoji}</span>
                      {safeReactionAvatar ? (
                        <img
                          src={safeReactionAvatar}
                          alt={fp?.displayName ?? r.userUid.slice(0, 8)}
                          className="h-4 w-4 rounded-full object-cover"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <span className="font-medium text-[var(--text-primary)]">
                        {fp?.displayName ?? r.userUid.slice(0, 8)}
                      </span>
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="text-[var(--text-muted)]">Chưa có cảm xúc nào.</div>
            )}

            {viewsPanel.viewers.length > 0 ? (
              <div className="max-h-32 space-y-1.5 overflow-y-auto border-t border-[var(--border-hairline)] pt-2">
                {viewsPanel.viewers.map((v, i) => {
                  const fp = friendMap.get(v.userUid);
                  const name = fp?.displayName ?? v.userUid.slice(0, 8);
                  const safeViewerAvatar = sanitizeTrustedMediaUrl(fp?.profilePictureUrl);
                  return (
                    <div
                      key={`${v.userUid}-${i}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {safeViewerAvatar ? (
                          <img
                            src={safeViewerAvatar}
                            alt={name}
                            className="h-5 w-5 shrink-0 rounded-full object-cover"
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-xs font-bold text-[var(--accent-amber)]">
                            {name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="truncate text-[var(--text-primary)]">{name}</span>
                      </div>
                      <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                        {formatRelativeTimeVi(v.viewedAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Tactile 5x2 Reaction Dock */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
            <span>Thả cảm xúc nhanh</span>
            {lastReactedEmoji ? (
              <span className="text-[var(--accent-amber)]">Đã thả {lastReactedEmoji}</span>
            ) : null}
          </div>
          <div className="grid grid-cols-5 gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75 p-2.5">
            {OFFICIAL_REACTION_EMOJIS.map((emoji) => {
              const selected = lastReactedEmoji === emoji;
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onReact(emoji)}
                  aria-label={`Thả cảm xúc ${emoji}`}
                  className={`flex ${compact ? "h-9 text-base" : "h-10 text-lg"} items-center justify-center rounded-xl border transition active:scale-95 ${
                    selected
                      ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] shadow-[0_0_0_1px_rgba(255,209,102,0.38)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:-translate-y-0.5 hover:border-[var(--border-amber)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {emoji}
                </button>
              );
            })}
          </div>
        </div>

        {toast ? (
          <div className="rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-3 py-2 text-xs font-medium text-[var(--accent-amber)]">
            {toast}
          </div>
        ) : null}
      </div>

      {/* Bottom Reply Composer */}
      {!isOwnMoment ? (
        <form
          onSubmit={onSubmitReply}
          className="flex items-center gap-2 border-t border-[var(--border-hairline)] pt-3.5"
        >
          <input
            type="text"
            value={replyText}
            onChange={(e) => onReplyTextChange(e.target.value)}
            placeholder={`Nhắn cho ${authorName}...`}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            aria-label="Gửi tin nhắn trả lời"
            disabled={!canSubmitReply}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
              canSubmitReply
                ? "bg-[var(--accent-amber)] text-[var(--accent-ink)] shadow-[0_6px_18px_rgba(255,184,0,0.25)] hover:bg-[var(--accent-amber-hover)]"
                : "cursor-not-allowed border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sendingReply ? "Đang gửi..." : "Gửi"}</span>
          </button>
        </form>
      ) : null}
    </div>
  );
}

export function FeedView({ initialFriendUid = null, isActive = true }: FeedViewProps) {
  const {
    client,
    uid,
    profile,
    friends,
    moments,
    feedLoading,
    feedLoadingMore,
    feedError,
    isFeedExhausted,
    settings,
    refreshFeed,
    loadMoreFeed,
    removeMomentLocally,
  } = useLocket();
  const globalToast = useToast();
  const isTet = settings.appTheme === "tet";

  const [selectedFriendUid, setSelectedFriendUid] = useState<string | null>(initialFriendUid);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [muted, setMuted] = useState(true);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewsPanel, setViewsPanel] = useState<MomentViewsResult | null>(null);
  const [viewsLoading, setViewsLoading] = useState(false);
  const [reactedByMoment, setReactedByMoment] = useState<Record<string, string>>({});
  const [burstEmoji, setBurstEmoji] = useState<string | null>(null);
  const [stripEdges, setStripEdges] = useState({ left: false, right: false });
  const [exportingZip, setExportingZip] = useState(false);
  const [exportProgress, setExportProgress] = useState<BulkExportProgressPayload | null>(null);

  const viewedUidsRef = useRef<Set<string>>(new Set());
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const filterStripRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const burstTimerRef = useRef<number | null>(null);

  const layoutMode: FeedLayoutMode = settings.feedLayout;
  const currentExhausted = isFeedExhausted(selectedFriendUid ?? undefined);
  const friendMap = useMemo(() => new Map(friends.map((f) => [f.uid, f.profile])), [friends]);

  // Highlight friends who shared a moment within the last 24h
  const recentAuthorUids = useMemo(() => {
    const cutoff = Date.now() - RECENT_24H_MS;
    const set = new Set<string>();
    for (const m of moments) {
      const ts = toValidDate(m.createdAt)?.getTime() ?? 0;
      if (ts >= cutoff) set.add(m.userUid);
    }
    return set;
  }, [moments]);

  useEffect(() => {
    setSelectedFriendUid(initialFriendUid);
    setSelectedIndex(0);
    setLightboxOpen(false);
  }, [initialFriendUid]);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
      }
    };
  }, []);

  const filteredMoments = useMemo<MomentItem[]>(() => {
    if (!selectedFriendUid) return moments;
    return moments.filter((m) => m.userUid === selectedFriendUid);
  }, [moments, selectedFriendUid]);

  const indexByUid = useMemo(() => {
    const map = new Map<string, number>();
    filteredMoments.forEach((m, idx) => map.set(m.momentUid, idx));
    return map;
  }, [filteredMoments]);

  const groupedSections = useMemo(() => {
    const groups: Array<{ label: string; items: MomentItem[] }> = [];
    const byLabel = new Map<string, MomentItem[]>();
    for (const item of filteredMoments) {
      const label = getDateBucketLabel(item.createdAt);
      let arr = byLabel.get(label);
      if (!arr) {
        arr = [];
        byLabel.set(label, arr);
        groups.push({ label, items: arr });
      }
      arr.push(item);
    }
    return groups;
  }, [filteredMoments]);

  const activeMoment = filteredMoments[selectedIndex] ?? filteredMoments[0] ?? null;
  const activeMomentUid = activeMoment?.momentUid ?? null;
  const isOwnMoment = Boolean(activeMoment && uid && activeMoment.userUid === uid);

  useEffect(() => {
    if (selectedIndex >= filteredMoments.length && filteredMoments.length > 0) {
      setSelectedIndex(0);
    }
  }, [selectedIndex, filteredMoments.length]);

  useEffect(() => {
    if (activeMomentUid !== undefined) {
      setViewsPanel(null);
      setShareOpen(false);
      setConfirmDelete(false);
    }
  }, [activeMomentUid]);

  useEffect(() => {
    if (!client || !activeMomentUid || isOwnMoment || settings.ghostMode) return;
    if (viewedUidsRef.current.has(activeMomentUid)) return;
    viewedUidsRef.current.add(activeMomentUid);
    void client.moments.markAsViewed(activeMomentUid).catch(() => undefined);
  }, [client, activeMomentUid, isOwnMoment, settings.ghostMode]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    const isDesktopScroll = window.matchMedia("(min-width: 768px)").matches;
    const rootEl = layoutMode && isDesktopScroll ? gridScrollRef.current : null;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (
          entry?.isIntersecting &&
          !feedLoading &&
          !feedLoadingMore &&
          !feedError &&
          !currentExhausted &&
          filteredMoments.length > 0
        ) {
          void loadMoreFeed(selectedFriendUid ?? undefined);
        }
      },
      { root: rootEl, rootMargin: "360px 0px", threshold: 0.01 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    layoutMode,
    feedLoading,
    feedLoadingMore,
    feedError,
    currentExhausted,
    filteredMoments.length,
    loadMoreFeed,
    selectedFriendUid,
  ]);

  // Pause active Feed video whenever tab is hidden, window is minimized/tray-hidden, or unfocused
  const activeVideoUrl = activeMoment?.videoUrl ?? null;
  useEffect(() => {
    if (!activeVideoUrl) return;
    const syncPlayback = () => {
      const vid = videoRef.current;
      if (!vid) return;
      const shouldPause = !isActive || document.hidden || !document.hasFocus();
      if (shouldPause) {
        vid.pause();
      } else {
        void vid.play().catch(() => undefined);
      }
    };
    syncPlayback();
    window.addEventListener("blur", syncPlayback);
    window.addEventListener("focus", syncPlayback);
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      window.removeEventListener("blur", syncPlayback);
      window.removeEventListener("focus", syncPlayback);
      document.removeEventListener("visibilitychange", syncPlayback);
    };
  }, [isActive, activeVideoUrl]);

  // Predictive adjacent-frame prefetching for 0ms arrow-key transitions
  useEffect(() => {
    if (!isActive || filteredMoments.length === 0) return;
    prefetchAdjacentMoments(filteredMoments, selectedIndex);
  }, [isActive, filteredMoments, selectedIndex]);

  const showToast = useCallback(
    (msg: string, variant: "success" | "info" | "error" = "info") => {
      globalToast.push(msg, variant, 2600);
    },
    [globalToast],
  );

  const triggerEmojiBurst = useCallback((emoji: string) => {
    setBurstEmoji(emoji);
    if (burstTimerRef.current !== null) {
      window.clearTimeout(burstTimerRef.current);
    }
    burstTimerRef.current = window.setTimeout(() => {
      setBurstEmoji(null);
      burstTimerRef.current = null;
    }, 1050);
  }, []);

  const handleReactTarget = useCallback(
    async (targetMoment: MomentItem, emoji: string) => {
      if (!client) return;
      setReactedByMoment((prev) => ({ ...prev, [targetMoment.momentUid]: emoji }));
      if (targetMoment.momentUid === activeMomentUid) {
        triggerEmojiBurst(emoji);
      }
      try {
        await client.moments.reactToMoment(targetMoment.momentUid, emoji);
        showToast(`Đã thả ${emoji}`, "success");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Thả cảm xúc thất bại", "error");
      }
    },
    [client, activeMomentUid, triggerEmojiBurst, showToast],
  );

  const handleSaveTarget = useCallback(
    async (targetMoment: MomentItem) => {
      const rawUrl = targetMoment.videoUrl ?? targetMoment.imageUrl ?? targetMoment.thumbnailUrl;
      const url = sanitizeTrustedMediaUrl(rawUrl);
      if (!url) {
        showToast("Nguồn media không hợp lệ hoặc ngoài danh sách tin cậy.", "error");
        return;
      }
      const ext = targetMoment.videoUrl ? "mp4" : "webp";
      try {
        const ok = await saveMediaToDisk(url, `locket_${targetMoment.momentUid}.${ext}`);
        if (ok) showToast("Đã lưu media về máy!", "success");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Lưu media thất bại", "error");
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && lightboxOpen) {
        setLightboxOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "ArrowRight") {
        setSelectedIndex((i) => Math.min(filteredMoments.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === " " && activeMoment?.videoUrl && videoRef.current) {
        e.preventDefault();
        if (videoRef.current.paused) {
          void videoRef.current.play().catch(() => undefined);
        } else {
          videoRef.current.pause();
        }
      } else if ((e.key === "m" || e.key === "M") && activeMoment?.videoUrl) {
        e.preventDefault();
        setMuted((m) => !m);
      } else if ((e.key === "s" || e.key === "S") && activeMoment) {
        e.preventDefault();
        void handleSaveTarget(activeMoment);
      } else if (e.key >= "1" && e.key <= "5" && activeMoment) {
        const emoji = OFFICIAL_REACTION_EMOJIS[Number(e.key) - 1];
        if (emoji) {
          e.preventDefault();
          void handleReactTarget(activeMoment, emoji);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    isActive,
    filteredMoments.length,
    lightboxOpen,
    activeMoment,
    handleReactTarget,
    handleSaveTarget,
  ]);

  const updateFilterScrollEdges = useCallback(() => {
    const el = filterStripRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setStripEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const el = filterStripRef.current;
    if (!el || !isActive) return;
    const raf = window.requestAnimationFrame(updateFilterScrollEdges);
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateFilterScrollEdges) : null;
    ro?.observe(el);
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(updateFilterScrollEdges)
        : null;
    mo?.observe(el, { childList: true });
    window.addEventListener("resize", updateFilterScrollEdges);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener("resize", updateFilterScrollEdges);
    };
  }, [updateFilterScrollEdges, isActive]);

  function scrollFilterBy(delta: number) {
    filterStripRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  }

  function handleFilterWheel(e: WheelEvent<HTMLDivElement>) {
    if (!filterStripRef.current || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    filterStripRef.current.scrollLeft += e.deltaY;
  }

  async function handleFilterFriend(friendUid: string | null) {
    setSelectedFriendUid(friendUid);
    setSelectedIndex(0);
    setLightboxOpen(false);
    if (friendUid) {
      await refreshFeed(friendUid);
    }
  }

  const handleSelectTile = useCallback(
    (idx: number) => {
      setSelectedIndex(idx);
      const hasPinnedDesktopInspector =
        layoutMode === "split" && window.matchMedia("(min-width: 1024px)").matches;
      if (!hasPinnedDesktopInspector) {
        setLightboxOpen(true);
      }
    },
    [layoutMode],
  );

  const handleQuickHeart = useCallback(
    (m: MomentItem) => {
      void handleReactTarget(m, "❤️");
    },
    [handleReactTarget],
  );

  const handleQuickSave = useCallback(
    (m: MomentItem) => {
      void handleSaveTarget(m);
    },
    [handleSaveTarget],
  );

  async function handleReact(emoji: string) {
    if (!activeMoment) return;
    await handleReactTarget(activeMoment, emoji);
  }

  async function handleQuickReply(e: FormEvent) {
    e.preventDefault();
    if (!client || !activeMoment || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      await client.chat.sendMessage({
        receiverUid: activeMoment.userUid,
        momentUid: activeMoment.momentUid,
        text: replyText.trim(),
      });
      setReplyText("");
      showToast("Đã gửi tin nhắn trả lời!", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gửi tin nhắn thất bại", "error");
    } finally {
      setSendingReply(false);
    }
  }

  async function handleShareToFriend(friendUid: string, friendName: string) {
    if (!client || !activeMoment) return;
    try {
      await client.chat.sendMessage({
        receiverUid: friendUid,
        momentUid: activeMoment.momentUid,
      });
      setShareOpen(false);
      showToast(`Đã chia sẻ Locket tới ${friendName}!`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Chia sẻ thất bại", "error");
    }
  }

  async function handleLoadViews() {
    if (!client || !activeMoment) return;
    setViewsLoading(true);
    try {
      const data = await client.moments.getMomentViews(activeMoment.momentUid);
      setViewsPanel(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể tải lượt xem", "error");
    } finally {
      setViewsLoading(false);
    }
  }

  useEffect(() => {
    let disposed = false;
    let unsub: (() => void) | undefined;
    void subscribeAppEvent<BulkExportProgressPayload>("media:export-progress", (payload) => {
      setExportProgress(payload);
    }).then((fn) => {
      if (disposed) fn();
      else unsub = fn;
    });
    return () => {
      disposed = true;
      unsub?.();
    };
  }, []);

  async function handleBulkExportZip() {
    if (exportingZip || filteredMoments.length === 0) return;
    if (!isTauriRuntime()) {
      showToast("Sao lưu gói ZIP hàng loạt chỉ khả dụng trên bản LocketDesk Desktop.", "info");
      return;
    }

    const entries: BulkExportMomentEntry[] = [];
    for (const m of filteredMoments) {
      const rawUrl = m.videoUrl ?? m.imageUrl ?? m.thumbnailUrl;
      const safeUrl = sanitizeTrustedMediaUrl(rawUrl);
      if (!safeUrl) continue;
      const isVideo = Boolean(m.videoUrl);
      const ext = isVideo ? "mp4" : "webp";
      const d = toValidDate(m.createdAt);
      const datePrefix = d
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}-${String(d.getMinutes()).padStart(2, "0")}`
        : "unknown-date";
      const authorRaw =
        m.author?.displayName ?? friendMap.get(m.userUid)?.displayName ?? m.userUid.slice(0, 8);
      const safeAuthor =
        authorRaw
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .replace(/đ/g, "d")
          .replace(/Đ/g, "D")
          .replace(/[^a-zA-Z0-9_-]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 24) || "user";
      const uidShort = m.momentUid.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 8) || "id";
      entries.push({
        momentUid: m.momentUid,
        url: safeUrl,
        suggestedFilename: `${datePrefix}_${safeAuthor}_${uidShort}.${ext}`,
        authorName: authorRaw,
        caption: getDisplayCaption(m) || null,
        createdAtIso: m.createdAtIso,
        isVideo,
      });
    }

    if (entries.length === 0) {
      showToast("Không có media hợp lệ để sao lưu.", "error");
      return;
    }

    const scopeSlug =
      selectedFriendUid === null
        ? "All"
        : selectedFriendUid === uid
          ? "MyMoments"
          : (friendMap.get(selectedFriendUid)?.username ?? selectedFriendUid.slice(0, 8));
    const today = new Date();
    const todaySlug = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

    setExportingZip(true);
    setExportProgress(null);
    try {
      const res = await exportMomentsArchive(
        entries,
        `LocketDesk_Backup_${scopeSlug}_${todaySlug}.zip`,
      );
      if (res.saved) {
        const sizeMb = (res.totalBytes / (1024 * 1024)).toFixed(1);
        showToast(`Đã sao lưu ${res.exportedCount} kỷ niệm (${sizeMb} MB) thành công!`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Sao lưu kỷ niệm thất bại", "error");
    } finally {
      setExportingZip(false);
      setExportProgress(null);
    }
  }

  async function handleSaveMedia() {
    if (!activeMoment) return;
    await handleSaveTarget(activeMoment);
  }

  async function handleDeleteMoment() {
    if (!client || !activeMoment || !isOwnMoment) return;
    try {
      await client.moments.deleteMoment(activeMoment.momentUid, activeMoment.userUid);
      await removeMomentLocally(activeMoment.momentUid);
      setConfirmDelete(false);
      setLightboxOpen(false);
      showToast("Đã xóa khoảnh khắc.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Xóa thất bại", "error");
    }
  }

  const sentinelFooter = (
    <div
      ref={loadMoreSentinelRef}
      className="flex flex-col items-center justify-center gap-2 py-5 text-xs"
    >
      {feedLoadingMore ? (
        <span className="text-[var(--text-secondary)]">Đang tải thêm 30 khoảnh khắc...</span>
      ) : feedError ? (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-3.5 py-2 text-[var(--danger)]">
          <span>{feedError}</span>
          <button
            type="button"
            onClick={() =>
              filteredMoments.length === 0
                ? void refreshFeed(selectedFriendUid ?? undefined)
                : void loadMoreFeed(selectedFriendUid ?? undefined)
            }
            className="rounded-lg border border-[var(--border-amber)] bg-[var(--bg-surface)] px-2.5 py-1 font-semibold text-[var(--accent-amber)] hover:bg-[var(--bg-elevated)]"
          >
            Thử lại
          </button>
        </div>
      ) : !currentExhausted && filteredMoments.length > 0 ? (
        <button
          type="button"
          onClick={() => void loadMoreFeed(selectedFriendUid ?? undefined)}
          className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2 font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:bg-[var(--bg-elevated)]"
        >
          Tải thêm 30 tin
        </button>
      ) : filteredMoments.length > 0 ? (
        <span className="text-[var(--text-muted)]">
          Đã hiển thị toàn bộ {filteredMoments.length} khoảnh khắc
        </span>
      ) : null}
    </div>
  );

  const positionLabel =
    filteredMoments.length > 0
      ? `${Math.min(selectedIndex + 1, filteredMoments.length)} / ${filteredMoments.length}`
      : undefined;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3 px-4 pb-4 pt-1 md:h-full md:min-h-0 md:px-5 md:pb-5 md:pt-1.5">
      {/* Borderless Story-Avatar Friend Filter Rail with Smooth Edge Fades */}
      <div className="group/rail relative flex shrink-0 items-center">
        <div
          ref={filterStripRef}
          onWheel={handleFilterWheel}
          onScroll={updateFilterScrollEdges}
          className="kf-no-scrollbar flex min-w-0 flex-1 items-start gap-2.5 overflow-x-auto px-1 py-1.5"
        >
          {/* All Friends */}
          <button
            type="button"
            onClick={() => void handleFilterFriend(null)}
            className="group flex w-[60px] shrink-0 flex-col items-center gap-1.5 text-center"
          >
            <span className="relative flex h-11 w-11 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-105">
              <span
                className={`flex h-full w-full items-center justify-center rounded-full transition ${
                  selectedFriendUid === null
                    ? "bg-[var(--accent-amber)] text-[var(--accent-ink)] ring-2 ring-[var(--accent-amber)] ring-offset-2 ring-offset-[var(--bg-canvas)] shadow-[0_6px_18px_rgba(255,184,0,0.22)]"
                    : isTet
                      ? "bg-[var(--bg-elevated)] text-[var(--text-secondary)] ring-1 ring-[rgba(255,209,102,0.34)] ring-offset-2 ring-offset-[var(--bg-canvas)] group-hover:text-[var(--text-primary)] group-hover:ring-[var(--accent-amber)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] ring-1 ring-white/12 ring-offset-2 ring-offset-[var(--bg-canvas)] group-hover:text-[var(--text-primary)] group-hover:ring-white/30"
                }`}
              >
                <Users className="h-[18px] w-[18px]" />
              </span>
              {friends.length > 0 ? (
                <span className="absolute -bottom-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--bg-canvas)] bg-[var(--bg-panel)] px-1 font-mono-code text-[9px] font-bold text-[var(--text-primary)] tabular-nums">
                  {friends.length}
                </span>
              ) : null}
            </span>
            <span
              className={`w-full truncate text-[11px] leading-tight transition ${
                selectedFriendUid === null
                  ? "font-bold text-[var(--accent-amber)]"
                  : "font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
              }`}
            >
              Tất cả
            </span>
          </button>

          {/* Self */}
          {uid
            ? (() => {
                const active = selectedFriendUid === uid;
                const safeSelfAvatar = sanitizeTrustedMediaUrl(profile?.profilePictureUrl);
                return (
                  <button
                    type="button"
                    onClick={() => void handleFilterFriend(uid)}
                    className="group flex w-[60px] shrink-0 flex-col items-center gap-1.5 text-center"
                  >
                    <span
                      className={`flex h-11 w-11 items-center justify-center overflow-hidden rounded-full transition duration-150 group-hover:scale-105 ${
                        active
                          ? "ring-2 ring-[var(--accent-amber)] ring-offset-2 ring-offset-[var(--bg-canvas)]"
                          : isTet
                            ? "ring-1 ring-[rgba(255,209,102,0.36)] ring-offset-2 ring-offset-[var(--bg-canvas)] group-hover:ring-[var(--accent-amber)]"
                            : "ring-1 ring-white/14 ring-offset-2 ring-offset-[var(--bg-canvas)] group-hover:ring-white/35"
                      }`}
                    >
                      {safeSelfAvatar ? (
                        <img
                          src={safeSelfAvatar}
                          alt={profile?.displayName ?? "Của tôi"}
                          className="h-full w-full object-cover"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center bg-[var(--accent-amber-soft)] text-sm font-bold text-[var(--accent-amber)]">
                          {(profile?.displayName ?? "T").slice(0, 1).toUpperCase()}
                        </span>
                      )}
                    </span>
                    <span
                      className={`w-full truncate text-[11px] leading-tight transition ${
                        active
                          ? "font-bold text-[var(--accent-amber)]"
                          : "font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Của tôi
                    </span>
                  </button>
                );
              })()
            : null}

          {/* Friends */}
          {friends.map((f) => {
            const active = selectedFriendUid === f.uid;
            const hasRecent = recentAuthorUids.has(f.uid);
            const safeFriendAvatar = sanitizeTrustedMediaUrl(f.profile?.profilePictureUrl);
            const displayName = f.profile?.displayName ?? f.uid.slice(0, 6);
            return (
              <button
                key={f.uid}
                type="button"
                onClick={() => void handleFilterFriend(f.uid)}
                className="group flex w-[60px] shrink-0 flex-col items-center gap-1.5 text-center"
              >
                <span
                  className={`flex h-11 w-11 items-center justify-center overflow-hidden rounded-full transition duration-150 group-hover:scale-105 ${
                    active
                      ? "ring-2 ring-[var(--accent-amber)] ring-offset-2 ring-offset-[var(--bg-canvas)]"
                      : hasRecent
                        ? isTet
                          ? "ring-2 ring-[var(--accent-amber)]/90 ring-offset-2 ring-offset-[var(--bg-canvas)] shadow-[0_0_12px_rgba(255,209,102,0.2)]"
                          : "ring-[1.5px] ring-[var(--accent-amber)]/85 ring-offset-2 ring-offset-[var(--bg-canvas)]"
                        : isTet
                          ? "ring-1 ring-[rgba(255,209,102,0.28)] ring-offset-2 ring-offset-[var(--bg-canvas)] group-hover:ring-[rgba(255,209,102,0.62)]"
                          : "ring-1 ring-white/12 ring-offset-2 ring-offset-[var(--bg-canvas)] group-hover:ring-white/30"
                  }`}
                >
                  {safeFriendAvatar ? (
                    <img
                      src={safeFriendAvatar}
                      alt={displayName}
                      className="h-full w-full object-cover"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-[var(--bg-elevated)] text-sm font-bold text-[var(--text-primary)]">
                      {displayName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </span>
                <span
                  className={`w-full truncate text-[11px] leading-tight transition ${
                    active
                      ? "font-bold text-[var(--accent-amber)]"
                      : hasRecent
                        ? "font-medium text-[var(--text-primary)]"
                        : "font-medium text-[var(--text-muted)] group-hover:text-[var(--text-primary)]"
                  }`}
                >
                  {displayName}
                </span>
              </button>
            );
          })}
        </div>

        {/* Left Edge Fade + Scroll Button (dead-center on 44px avatars: py-1.5 + 22px = 28px) */}
        {stripEdges.left ? (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-14 bg-gradient-to-r from-[var(--bg-canvas)] via-[var(--bg-canvas)]/80 to-transparent">
            <button
              type="button"
              onClick={() => scrollFilterBy(-320)}
              aria-label="Cuộn danh sách bạn bè sang trái"
              className="pointer-events-auto absolute left-0.5 top-[28px] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-floating)]/96 text-[var(--text-primary)] opacity-90 shadow-lg transition hover:scale-105 hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)] hover:opacity-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {/* Right Edge Fade + Scroll Button (dead-center on 44px avatars: py-1.5 + 22px = 28px) */}
        {stripEdges.right ? (
          <div className="pointer-events-none absolute inset-y-0 right-[136px] z-10 w-14 bg-gradient-to-l from-[var(--bg-canvas)] via-[var(--bg-canvas)]/85 to-transparent">
            <button
              type="button"
              onClick={() => scrollFilterBy(320)}
              aria-label="Cuộn danh sách bạn bè sang phải"
              className="pointer-events-auto absolute right-0.5 top-[28px] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-floating)]/96 text-[var(--text-primary)] opacity-92 shadow-lg transition hover:scale-105 hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)] hover:opacity-100"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {/* Bulk Backup ZIP CTA */}
        {filteredMoments.length > 0 ? (
          <div className="ml-2 flex shrink-0 items-center">
            <button
              type="button"
              disabled={exportingZip}
              onClick={() => void handleBulkExportZip()}
              title="Sao lưu toàn bộ ảnh & video đang lọc thành gói .zip lưu kỷ niệm"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-amber)] hover:text-[var(--accent-amber)] disabled:cursor-wait disabled:opacity-65 ${
                isTet
                  ? "border-[rgba(255,209,102,0.42)] bg-[var(--bg-elevated)] shadow-[inset_0_1px_0_rgba(255,240,196,0.16)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-surface)]"
              }`}
            >
              <FileArchive className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
              <span className="tabular-nums">
                {exportingZip
                  ? exportProgress
                    ? `Sao lưu ${exportProgress.completed}/${exportProgress.total}`
                    : "Đang đóng gói..."
                  : `Sao lưu ZIP (${filteredMoments.length})`}
              </span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Empty / Shimmer Loading State */}
      {filteredMoments.length === 0 ? (
        feedLoading ? (
          <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {SKELETON_KEYS.map((skKey) => (
              <div
                key={skKey}
                aria-hidden="true"
                className="kf-shimmer aspect-square rounded-2xl border border-[var(--border-hairline)]"
              />
            ))}
          </div>
        ) : (
          <div className="relative flex flex-1">
            {isTet ? (
              <TetCardConfetti
                insetClass="inset-x-6 w-[calc(100%-48px)]"
                svgHeight={6}
                opacity={0.86}
              />
            ) : null}
            <div className="kf-surface relative flex flex-1 flex-col items-center justify-center gap-2 overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-12 text-center">
              {isTet ? <TetBlossomCorner /> : null}
              {isTet ? (
                <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-2xl border border-[rgba(255,201,77,0.24)] bg-[var(--bg-panel)] text-[#ffd97a]">
                  <TetBlossomMark className="h-4 w-4" />
                </div>
              ) : null}
              <div className="font-display text-sm font-semibold text-[var(--text-primary)]">
                Chưa có khoảnh khắc nào trong bộ lọc này
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Chọn người bạn khác ở thanh phía trên hoặc bấm Đồng bộ để tải thêm lịch sử.
              </p>
            </div>
          </div>
        )
      ) : layoutMode === "split" ? (
        /* Split layout: date-grouped contact sheet + pinned Obsidian inspector */
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_396px] xl:grid-cols-[minmax(0,1fr)_428px]">
          <div
            ref={gridScrollRef}
            className="kf-no-scrollbar min-w-0 space-y-5 md:min-h-0 md:overflow-y-auto"
          >
            {groupedSections.map((section) => (
              <section key={section.label} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-1 items-center gap-2">
                    {isTet ? (
                      <TetBlossomMark className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                    ) : null}
                    <h2 className="font-display text-xs font-bold text-[var(--text-primary)]">
                      {section.label}
                    </h2>
                    <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)] tabular-nums">
                      {section.items.length}
                    </span>
                    {isTet ? (
                      <span
                        aria-hidden="true"
                        className="ml-1 h-px flex-1 bg-gradient-to-r from-[rgba(255,209,102,0.28)] to-transparent"
                      />
                    ) : null}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {section.items.map((m) => {
                    const idx = indexByUid.get(m.momentUid) ?? 0;
                    return (
                      <MomentGridCard
                        key={m.momentUid}
                        moment={m}
                        index={idx}
                        active={idx === selectedIndex}
                        onSelect={handleSelectTile}
                        onQuickHeart={handleQuickHeart}
                        onQuickSave={handleQuickSave}
                      />
                    );
                  })}
                </div>
              </section>
            ))}

            {feedLoadingMore ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {SKELETON_KEYS.slice(0, 6).map((skKey) => (
                  <div
                    key={skKey}
                    aria-hidden="true"
                    className="kf-shimmer aspect-square rounded-2xl border border-[var(--border-hairline)]"
                  />
                ))}
              </div>
            ) : null}
            {sentinelFooter}
          </div>

          {/* Right Pinned Inspector with Ambient Backlit Glow */}
          {activeMoment ? (
            <aside
              className={`kf-surface relative hidden min-h-0 min-w-0 flex-col overflow-y-auto rounded-[var(--radius-card)] border bg-[var(--bg-panel)] p-4 lg:flex ${
                isTet ? "border-[rgba(255,209,102,0.36)]" : "border-[var(--border-hairline)]"
              }`}
            >
              {isTet ? (
                <>
                  <TetFiligreeCorners />
                  <TetBlossomCorner />
                </>
              ) : null}
              <div className="relative z-10 flex flex-1 flex-col gap-4">
                <MomentMediaFrame
                  moment={activeMoment}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  canPrev={selectedIndex > 0}
                  canNext={selectedIndex < filteredMoments.length - 1}
                  onPrev={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                  onNext={() =>
                    setSelectedIndex((i) => Math.min(filteredMoments.length - 1, i + 1))
                  }
                  onOpenLightbox={() => setLightboxOpen(true)}
                  maxWidthClass="max-w-[336px]"
                  showAmbientBackdrop
                  burstEmoji={burstEmoji}
                  videoRef={videoRef}
                  {...(positionLabel ? { positionLabel } : {})}
                />

                <MomentDetailPanel
                  moment={activeMoment}
                  isOwnMoment={isOwnMoment}
                  friends={friends}
                  friendMap={friendMap}
                  viewsPanel={viewsPanel}
                  viewsLoading={viewsLoading}
                  replyText={replyText}
                  sendingReply={sendingReply}
                  lastReactedEmoji={reactedByMoment[activeMoment.momentUid] ?? null}
                  onReplyTextChange={setReplyText}
                  onSubmitReply={(e) => void handleQuickReply(e)}
                  onReact={(emoji) => void handleReact(emoji)}
                  onSaveMedia={() => void handleSaveMedia()}
                  onLoadViews={() => void handleLoadViews()}
                  onDeleteMoment={() => void handleDeleteMoment()}
                  confirmDelete={confirmDelete}
                  onRequestDelete={() => setConfirmDelete(true)}
                  onCancelDelete={() => setConfirmDelete(false)}
                  shareOpen={shareOpen}
                  onToggleShare={() => setShareOpen((s) => !s)}
                  onShareToFriend={(fUid, fName) => void handleShareToFriend(fUid, fName)}
                  toast={null}
                  compact
                />
              </div>
            </aside>
          ) : null}
        </div>
      ) : (
        /* Full-width date-grouped gallery + lightbox viewer */
        <div
          ref={gridScrollRef}
          className="kf-no-scrollbar min-w-0 flex-1 space-y-5 md:min-h-0 md:overflow-y-auto"
        >
          {groupedSections.map((section) => (
            <section key={section.label} className="space-y-2.5">
              <div className="flex items-center gap-2">
                {isTet ? (
                  <TetBlossomMark className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                ) : null}
                <h2 className="font-display text-xs font-bold text-[var(--text-primary)]">
                  {section.label}
                </h2>
                <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)] tabular-nums">
                  {section.items.length}
                </span>
                {isTet ? (
                  <span
                    aria-hidden="true"
                    className="ml-1 h-px flex-1 bg-gradient-to-r from-[rgba(255,209,102,0.28)] to-transparent"
                  />
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                {section.items.map((m) => {
                  const idx = indexByUid.get(m.momentUid) ?? 0;
                  return (
                    <MomentGridCard
                      key={m.momentUid}
                      moment={m}
                      index={idx}
                      active={idx === selectedIndex}
                      onSelect={handleSelectTile}
                      onQuickHeart={handleQuickHeart}
                      onQuickSave={handleQuickSave}
                    />
                  );
                })}
              </div>
            </section>
          ))}

          {feedLoadingMore ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
              {SKELETON_KEYS.slice(0, 6).map((skKey) => (
                <div
                  key={skKey}
                  aria-hidden="true"
                  className="kf-shimmer aspect-square rounded-2xl border border-[var(--border-hairline)]"
                />
              ))}
            </div>
          ) : null}

          {sentinelFooter}
        </div>
      )}

      {/* Leica Lightbox 2.0 Modal with Ambient Glow & Bottom Filmstrip Scrubber */}
      {lightboxOpen && activeMoment ? (
        <dialog
          open
          aria-label="Xem chi tiết Locket"
          className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none flex-col items-center justify-center gap-3 border-0 bg-transparent p-3 sm:p-6"
        >
          <button
            type="button"
            aria-label="Đóng nền cửa sổ xem ảnh"
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 bg-black/84 backdrop-blur-md"
          />

          <div className="locket-modal-in relative z-10 w-full max-w-[940px]">
            {isTet ? (
              <TetCardConfetti
                insetClass="inset-x-6 w-[calc(100%-48px)]"
                svgHeight={6}
                opacity={0.92}
              />
            ) : null}
            <div
              className={`kf-floating relative grid max-h-[82vh] w-full grid-cols-1 overflow-y-auto rounded-3xl border bg-[var(--bg-panel)] lg:grid-cols-[460px_minmax(0,1fr)] lg:overflow-hidden ${
                isTet ? "border-[rgba(255,209,102,0.42)]" : "border-[var(--border-strong)]"
              }`}
            >
              {isTet ? (
                <>
                  <TetFiligreeCorners />
                  <TetBlossomCorner />
                </>
              ) : null}
              <div className="relative z-10 flex min-w-0 items-center justify-center border-b border-[var(--border-hairline)] lg:border-b-0 lg:border-r">
                <MomentMediaFrame
                  moment={activeMoment}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  canPrev={selectedIndex > 0}
                  canNext={selectedIndex < filteredMoments.length - 1}
                  onPrev={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                  onNext={() =>
                    setSelectedIndex((i) => Math.min(filteredMoments.length - 1, i + 1))
                  }
                  maxWidthClass="max-w-[404px]"
                  showAmbientBackdrop
                  burstEmoji={burstEmoji}
                  videoRef={videoRef}
                  {...(positionLabel ? { positionLabel } : {})}
                />
              </div>

              <div className="relative z-10 flex min-w-0 flex-col overflow-y-auto p-5 lg:p-6">
                <MomentDetailPanel
                  moment={activeMoment}
                  isOwnMoment={isOwnMoment}
                  friends={friends}
                  friendMap={friendMap}
                  viewsPanel={viewsPanel}
                  viewsLoading={viewsLoading}
                  replyText={replyText}
                  sendingReply={sendingReply}
                  lastReactedEmoji={reactedByMoment[activeMoment.momentUid] ?? null}
                  onReplyTextChange={setReplyText}
                  onSubmitReply={(e) => void handleQuickReply(e)}
                  onReact={(emoji) => void handleReact(emoji)}
                  onSaveMedia={() => void handleSaveMedia()}
                  onLoadViews={() => void handleLoadViews()}
                  onDeleteMoment={() => void handleDeleteMoment()}
                  confirmDelete={confirmDelete}
                  onRequestDelete={() => setConfirmDelete(true)}
                  onCancelDelete={() => setConfirmDelete(false)}
                  shareOpen={shareOpen}
                  onToggleShare={() => setShareOpen((s) => !s)}
                  onShareToFriend={(fUid, fName) => void handleShareToFriend(fUid, fName)}
                  onCloseModal={() => setLightboxOpen(false)}
                  toast={null}
                />
              </div>
            </div>
          </div>

          {/* Filmstrip Thumbnail Scrubber */}
          {filteredMoments.length > 1 ? (
            <div
              className={`locket-modal-in relative z-10 flex max-w-[940px] items-center gap-1.5 overflow-x-auto rounded-2xl border px-3 py-2 backdrop-blur-xl kf-no-scrollbar ${
                isTet
                  ? "border-[rgba(255,209,102,0.34)] bg-[#2B070F]/90"
                  : "border-white/12 bg-black/75"
              }`}
            >
              {filteredMoments
                .slice(
                  Math.max(0, selectedIndex - 8),
                  Math.min(filteredMoments.length, selectedIndex + 9),
                )
                .map((m) => {
                  const idx = indexByUid.get(m.momentUid) ?? 0;
                  const isCur = idx === selectedIndex;
                  const thumb = sanitizeTrustedMediaUrl(m.thumbnailUrl ?? m.imageUrl);
                  return (
                    <button
                      key={m.momentUid}
                      type="button"
                      onClick={() => setSelectedIndex(idx)}
                      aria-label={`Chuyển đến khoảnh khắc ${idx + 1}`}
                      className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border transition ${
                        isCur
                          ? "scale-105 border-[var(--accent-amber)] ring-2 ring-[var(--accent-amber)]/50"
                          : isTet
                            ? "border-[rgba(255,209,102,0.22)] opacity-65 hover:opacity-100"
                            : "border-white/10 opacity-60 hover:opacity-100"
                      }`}
                    >
                      {thumb ? (
                        <SmartMediaImage
                          src={thumb}
                          alt=""
                          showShimmer={false}
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </button>
                  );
                })}
            </div>
          ) : null}
        </dialog>
      ) : null}
    </div>
  );
}
