import {
  type CaptionPreset,
  LOCKET_MAX_VIDEO_BYTES,
  buildCaptionOverlay,
  buildMusicOverlay,
  buildReviewOverlay,
  buildTimeOverlay,
  getCaptionPresets,
  getCaptionSections,
} from "@keepframe/core";
import {
  Camera,
  Check,
  ClipboardPaste,
  Clock,
  FlipHorizontal,
  ImagePlus,
  Move,
  Music2,
  RotateCcw,
  Scissors,
  Send,
  Sparkles,
  Square,
  Star,
  Upload,
  Video,
  X,
  ZoomIn,
} from "lucide-react";
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  NOEL_STUDIO_GRADIENTS,
  NoelCardSnowDrift,
  NoelCornerFrost,
  NoelSnowflakeMark,
} from "../components/NoelDecorations.tsx";
import { OverlayPill } from "../components/OverlayPill.tsx";
import {
  TET_STUDIO_GRADIENTS,
  TetBlossomCorner,
  TetBlossomMark,
  TetCardConfetti,
} from "../components/TetDecorations.tsx";
import { useToast } from "../components/ToastProvider.tsx";
import { useLocket } from "../lib/client-context.tsx";
import {
  computeSquareCropRect,
  convertImageBlobToSquareWebp,
  extractVideoThumbnailWebp,
} from "../lib/media-utils.ts";
import {
  type FfmpegStatus,
  checkFfmpegStatus,
  detectNowPlayingMedia,
  isTauriRuntime,
  pickAndCompressVideoWithSidecar,
  subscribeAppEvent,
  transcodeVideoBytesForLocket,
} from "../lib/runtime.ts";

type StudioOverlayMode = "caption" | "music" | "review" | "time";

interface PendingLargeVideo {
  name: string;
  extHint: string;
  rawBytes: Uint8Array;
  previewUrl: string;
}

const STUDIO_REVIEW_STARS = [1, 2, 3, 4, 5] as const;

type MediaDraft =
  | {
      kind: "image";
      sourceBlob: Blob;
      previewUrl: string;
      naturalWidth: number;
      naturalHeight: number;
    }
  | {
      kind: "video";
      previewUrl: string;
      videoBytes: Uint8Array;
      thumbnailBytes: Uint8Array;
      codec: string;
    };

export function StudioView({ onPosted }: { onPosted: () => void }) {
  const { client, friends, settings, prependPostedMoment } = useLocket();
  const isNoel = settings.appTheme === "noel";
  const isTet = settings.appTheme === "tet";
  const toast = useToast();

  const [draft, setDraft] = useState<MediaDraft | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffsetX, setCropOffsetX] = useState(0);
  const [cropOffsetY, setCropOffsetY] = useState(0);
  const [draggingCrop, setDraggingCrop] = useState(false);

  const [webcamActive, setWebcamActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [mirrorCamera, setMirrorCamera] = useState(true);
  const [ffmpegStatus, setFfmpegStatus] = useState<FfmpegStatus | null>(null);

  const [captionText, setCaptionText] = useState("");
  const [overlayMode, setOverlayMode] = useState<StudioOverlayMode>("caption");
  const [musicTitle, setMusicTitle] = useState("");
  const [musicArtist, setMusicArtist] = useState("");
  const [detectingMusic, setDetectingMusic] = useState(false);
  const [reviewStars, setReviewStars] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [timeCustomLabel, setTimeCustomLabel] = useState("");
  const [pendingLargeVideo, setPendingLargeVideo] = useState<PendingLargeVideo | null>(null);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimDurationSec, setTrimDurationSec] = useState(15);
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>("standard");
  const [customColorA, setCustomColorA] = useState("#FF5F6D");
  const [customColorB, setCustomColorB] = useState("#FFC371");
  const [useCustomGradient, setUseCustomGradient] = useState(false);
  const [customIcon, setCustomIcon] = useState("");
  const [presetSearch, setPresetSearch] = useState("");
  const [activeSection, setActiveSection] = useState<string>("ALL");

  const [audienceMode, setAudienceMode] = useState<"all" | "selected" | "self">("all");
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [recipientQuery, setRecipientQuery] = useState("");
  const [videoPriority, setVideoPriority] = useState<"balanced" | "video" | "audio">("balanced");

  const [compressState, setCompressState] = useState<{ percent: number; label: string } | null>(
    null,
  );
  const [posting, setPosting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastPresetTextRef = useRef<string>("");

  const allPresets = useMemo(() => getCaptionPresets(), []);
  const sections = useMemo(() => ["ALL", ...getCaptionSections()], []);

  const filteredPresets = useMemo<CaptionPreset[]>(() => {
    const q = presetSearch.trim().toLowerCase();
    return allPresets.filter((p) => {
      if (activeSection !== "ALL" && p.section !== activeSection) return false;
      if (!q) return true;
      return (
        p.text.toLowerCase().includes(q) ||
        p.key.toLowerCase().includes(q) ||
        (p.icon ?? "").includes(q)
      );
    });
  }, [allPresets, activeSection, presetSearch]);

  const filteredFriends = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter((f) => {
      const name = f.profile?.displayName.toLowerCase() ?? "";
      const user = f.profile?.username?.toLowerCase() ?? "";
      return name.includes(q) || user.includes(q);
    });
  }, [friends, recipientQuery]);

  // Detect FFmpeg availability once on mount (clean, lightweight probe)
  useEffect(() => {
    let active = true;
    void checkFfmpegStatus().then((st) => {
      if (active) setFfmpegStatus(st);
    });
    return () => {
      active = false;
    };
  }, []);

  const stopWebcam = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setWebcamActive(false);
    setRecording(false);
  }, []);

  useEffect(() => {
    return () => {
      stopWebcam();
    };
  }, [stopWebcam]);

  useEffect(() => {
    const url = draft?.previewUrl;
    return () => {
      if (url?.startsWith("blob:")) {
        URL.revokeObjectURL(url);
      }
    };
  }, [draft?.previewUrl]);

  useEffect(() => {
    const url = pendingLargeVideo?.previewUrl;
    return () => {
      if (url?.startsWith("blob:")) {
        URL.revokeObjectURL(url);
      }
    };
  }, [pendingLargeVideo?.previewUrl]);

  async function handleDetectNowPlaying() {
    setDetectingMusic(true);
    try {
      const detected = await detectNowPlayingMedia();
      if (detected?.title) {
        setMusicTitle(detected.title);
        setMusicArtist(detected.artist);
        setOverlayMode("music");
        toast.success(
          `Đã bắt nhạc: ${detected.title}${detected.artist ? ` — ${detected.artist}` : ""}`,
        );
      } else {
        toast.info("Chưa thấy trình phát nhạc nào đang chạy — bạn có thể gõ tên bài hát bên dưới.");
      }
    } finally {
      setDetectingMusic(false);
    }
  }

  async function handleCompressPendingLargeVideo() {
    if (!pendingLargeVideo) return;
    setErrorMsg(null);
    try {
      const result = await transcodeVideoBytesForLocket(pendingLargeVideo.rawBytes, {
        extHint: pendingLargeVideo.extHint,
        priority: videoPriority,
        trimStartSec,
        ...(trimDurationSec > 0 ? { trimDurationSec } : {}),
      });
      const previewUrl = URL.createObjectURL(
        new Blob([new Uint8Array(result.videoBytes)], { type: "video/mp4" }),
      );
      setPendingLargeVideo(null);
      setDraft({
        kind: "video",
        previewUrl,
        videoBytes: result.videoBytes,
        thumbnailBytes: result.thumbnailBytes,
        codec: "mp4",
      });
      setStatusMsg(
        `Đã cắt 1:1 & nén ${result.codec.toUpperCase()}: ${(result.videoBytes.byteLength / (1024 * 1024)).toFixed(2)} MB (${result.durationSec.toFixed(1)}s)`,
      );
      toast.success("Đã cắt & nén video chuẩn < 6 MB!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCompressState(null);
    }
  }

  useEffect(() => {
    let disposed = false;
    let unsub: (() => void) | undefined;
    void subscribeAppEvent<{ percent: number; label: string }>(
      "media:compress-progress",
      (payload) => {
        setCompressState(payload);
      },
    ).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unsub = fn;
      }
    });
    return () => {
      disposed = true;
      unsub?.();
    };
  }, []);

  const resetCrop = useCallback(() => {
    setCropZoom(1);
    setCropOffsetX(0);
    setCropOffsetY(0);
  }, []);

  const processImageBlob = useCallback(
    async (blob: Blob) => {
      setErrorMsg(null);
      setStatusMsg("Đang nạp ảnh vào khung ngắm 1:1...");
      try {
        const bitmap = await createImageBitmap(blob);
        const naturalWidth = bitmap.width;
        const naturalHeight = bitmap.height;
        bitmap.close();

        const previewUrl = URL.createObjectURL(blob);
        stopWebcam();
        resetCrop();
        setDraft({
          kind: "image",
          sourceBlob: blob,
          previewUrl,
          naturalWidth,
          naturalHeight,
        });
        const isRect = Math.abs(naturalWidth - naturalHeight) > 8;
        setStatusMsg(
          isRect
            ? `Sẵn sàng (${naturalWidth}×${naturalHeight}) · Kéo ảnh hoặc phóng to để chọn vùng cắt 1:1`
            : `Sẵn sàng (${naturalWidth}×${naturalHeight})`,
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Không thể đọc tệp ảnh này.");
        setStatusMsg(null);
      }
    },
    [stopWebcam, resetCrop],
  );

  // Global Ctrl+V clipboard image paste
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processImageBlob(file);
            return;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [processImageBlob]);

  async function startWebcam() {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1080 }, height: { ideal: 1080 }, facingMode: "user" },
        audio: true,
      });
      streamRef.current = stream;
      setWebcamActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 30);
    } catch (err) {
      setErrorMsg(`Không thể mở Webcam/Micro: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function captureWebcamPhoto() {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const side = Math.min(videoEl.videoWidth || 720, videoEl.videoHeight || 720);
    const sx = Math.floor(((videoEl.videoWidth || side) - side) / 2);
    const sy = Math.floor(((videoEl.videoHeight || side) - side) / 2);

    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (mirrorCamera) {
      ctx.translate(side, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, side, side);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (blob) {
      await processImageBlob(blob);
    }
  }

  function toggleWebcamRecording() {
    if (!streamRef.current) return;
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (typeof MediaRecorder === "undefined") {
      setErrorMsg(
        "WebView trên hệ thống hiện tại chưa hỗ trợ quay video trực tiếp. Bạn vẫn có thể chụp ảnh webcam hoặc tải video ≤ 6 MB.",
      );
      return;
    }

    const chunks: Blob[] = [];
    const candidates = [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp9",
      "video/webm",
    ];
    const supportedType = candidates.find((t) => MediaRecorder.isTypeSupported(t));
    const codecLabel = supportedType?.includes("mp4") ? "mp4" : "webm";
    let recorder: MediaRecorder;
    try {
      recorder = supportedType
        ? new MediaRecorder(streamRef.current, { mimeType: supportedType })
        : new MediaRecorder(streamRef.current);
    } catch (err) {
      setErrorMsg(
        `Không thể khởi chạy bộ quay video: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
    const effectiveMime = recorder.mimeType || supportedType || "video/webm";
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = async () => {
      const blob = new Blob(chunks, { type: effectiveMime });
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      if (rawBytes.byteLength > LOCKET_MAX_VIDEO_BYTES) {
        setErrorMsg(
          "Video quay trực tiếp vượt quá 6 MB (giới hạn của Locket). Vui lòng quay đoạn ngắn hơn.",
        );
        return;
      }
      const thumbBytes = await extractVideoThumbnailWebp(blob);
      const previewUrl = URL.createObjectURL(blob);
      stopWebcam();
      setDraft({
        kind: "video",
        previewUrl,
        videoBytes: rawBytes,
        thumbnailBytes: thumbBytes,
        codec: codecLabel,
      });
      setStatusMsg(`Đã quay xong (${(rawBytes.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
    };

    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
  }

  async function processFile(file: File) {
    setErrorMsg(null);
    if (file.type.startsWith("image/")) {
      await processImageBlob(file);
      return;
    }
    if (file.type.startsWith("video/")) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const extMatch = /\.([a-z0-9]{2,5})$/i.exec(file.name);
      const extHint = extMatch?.[1]?.toLowerCase() ?? "mp4";

      if (bytes.byteLength > LOCKET_MAX_VIDEO_BYTES) {
        const sizeMb = (bytes.byteLength / (1024 * 1024)).toFixed(1);
        if (isTauriRuntime() && ffmpegStatus?.available) {
          stopWebcam();
          setDraft(null);
          setTrimStartSec(0);
          setTrimDurationSec(15);
          setPendingLargeVideo({
            name: file.name,
            extHint,
            rawBytes: bytes,
            previewUrl: URL.createObjectURL(file),
          });
          setStatusMsg(
            `Video "${file.name}" (${sizeMb} MB > 6 MB) · Chọn đoạn cắt bên dưới rồi bấm Cắt 1:1 & Nén ngay`,
          );
          return;
        }
        setErrorMsg(
          `Không thể đăng trực tiếp "${file.name}" (${sizeMb} MB > 6 MB) vì máy chưa cài FFmpeg. Vui lòng cài FFmpeg hoặc chọn video ≤ 6 MB.`,
        );
        return;
      }
      setPendingLargeVideo(null);
      const thumbBytes = await extractVideoThumbnailWebp(file);
      const previewUrl = URL.createObjectURL(file);
      stopWebcam();
      setDraft({
        kind: "video",
        previewUrl,
        videoBytes: bytes,
        thumbnailBytes: thumbBytes,
        codec: extHint === "webm" ? "webm" : "mp4",
      });
      setStatusMsg(`Sẵn sàng (${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
    }
  }

  async function handleTauriPickAndCompressVideo() {
    setErrorMsg(null);
    if (!isTauriRuntime()) {
      setErrorMsg(
        "Nén video FFmpeg chỉ khả dụng trên ứng dụng Keepframe desktop. Trong bản preview trình duyệt, vui lòng chọn video ≤ 6 MB.",
      );
      return;
    }
    if (ffmpegStatus && !ffmpegStatus.available) {
      setErrorMsg(
        "Máy chưa cài đặt FFmpeg nên không hỗ trợ nén video > 6 MB. Bạn vẫn có thể chọn và đăng trực tiếp video ≤ 6 MB.",
      );
      return;
    }

    try {
      const result = await pickAndCompressVideoWithSidecar(videoPriority);
      if (!result) return;
      const previewUrl = URL.createObjectURL(
        new Blob([new Uint8Array(result.videoBytes)], { type: "video/mp4" }),
      );
      stopWebcam();
      setDraft({
        kind: "video",
        previewUrl,
        videoBytes: result.videoBytes,
        thumbnailBytes: result.thumbnailBytes,
        codec: result.codec,
      });
      setStatusMsg(
        `Nén ${result.codec.toUpperCase()} xong: ${(result.videoBytes.byteLength / (1024 * 1024)).toFixed(2)} MB (${result.durationSec.toFixed(1)}s)`,
      );
      toast.success("Đã nén video thành công < 6 MB!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCompressState(null);
    }
  }

  const liveOverlayPayload = useMemo(() => {
    const customCols = useCustomGradient ? [customColorA, customColorB] : undefined;
    if (overlayMode === "music") {
      if (!musicTitle.trim()) return null;
      return buildMusicOverlay({
        songTitle: musicTitle,
        ...(musicArtist.trim() ? { artist: musicArtist } : {}),
        ...(customCols ? { colors: customCols } : {}),
      });
    }
    if (overlayMode === "review") {
      return buildReviewOverlay({
        rating: reviewStars,
        ...(reviewComment.trim() ? { comment: reviewComment } : {}),
        ...(customCols ? { colors: customCols } : {}),
      });
    }
    if (overlayMode === "time") {
      return buildTimeOverlay({
        ...(timeCustomLabel.trim() ? { label: timeCustomLabel } : {}),
        ...(customCols ? { colors: customCols } : {}),
      });
    }
    if (
      !captionText.trim() &&
      selectedPresetKey === "standard" &&
      !useCustomGradient &&
      !customIcon.trim()
    ) {
      return null;
    }
    return buildCaptionOverlay({
      text: captionText,
      noteType: selectedPresetKey,
      ...(customIcon.trim() ? { icon: customIcon.trim() } : {}),
      ...(customCols ? { colors: customCols, textColor: "#FFFFFF" } : {}),
    });
  }, [
    overlayMode,
    musicTitle,
    musicArtist,
    reviewStars,
    reviewComment,
    timeCustomLabel,
    captionText,
    selectedPresetKey,
    useCustomGradient,
    customColorA,
    customColorB,
    customIcon,
  ]);

  const handlePublish = useCallback(async () => {
    if (!client || !draft || posting) return;
    setErrorMsg(null);
    setPosting(true);
    try {
      let thumbnailUrl = "";
      let videoUrl: string | undefined;

      if (draft.kind === "image") {
        setStatusMsg("Đang cắt 1:1 & xuất WebP chất lượng cao...");
        const webpBytes = await convertImageBlobToSquareWebp(draft.sourceBlob, 1080, 0.88, {
          zoom: cropZoom,
          offsetX: cropOffsetX,
          offsetY: cropOffsetY,
        });
        setStatusMsg("Đang tải ảnh lên Locket Storage...");
        thumbnailUrl = await client.storage.uploadMomentImage(webpBytes, "image/webp");
      } else {
        let uploadVideoBytes = draft.videoBytes;
        let uploadThumbBytes = draft.thumbnailBytes;

        // Auto-convert WebM (e.g. Webcam capture) -> H.264/HEVC MP4 so iOS Locket devices play cleanly
        if (draft.codec !== "mp4" && isTauriRuntime() && ffmpegStatus?.available) {
          setStatusMsg("Đang chuyển mã video Webcam sang chuẩn MP4 tương thích iPhone...");
          const converted = await transcodeVideoBytesForLocket(draft.videoBytes, {
            extHint: draft.codec,
            priority: videoPriority,
          });
          uploadVideoBytes = converted.videoBytes;
          if (converted.thumbnailBytes.byteLength > 0) {
            uploadThumbBytes = converted.thumbnailBytes;
          }
        }

        setStatusMsg("Đang tải video lên Locket Storage...");
        const [thumb, vid] = await Promise.all([
          client.storage.uploadMomentImage(uploadThumbBytes, "image/webp"),
          client.storage.uploadMomentVideo(uploadVideoBytes, "video/mp4"),
        ]);
        thumbnailUrl = thumb;
        videoUrl = vid;
      }

      const effectiveCaption =
        overlayMode === "caption"
          ? captionText.trim()
          : (liveOverlayPayload?.data.text?.trim() ?? "");

      setStatusMsg("Đang đăng khoảnh khắc...");
      const posted = await client.moments.postMoment({
        thumbnailUrl,
        ...(videoUrl ? { videoUrl } : {}),
        ...(effectiveCaption ? { caption: effectiveCaption } : {}),
        ...(liveOverlayPayload ? { overlays: [liveOverlayPayload] } : {}),
        isPrivate: audienceMode === "self",
        recipients: audienceMode === "selected" ? selectedRecipients : [],
      });

      await prependPostedMoment(posted);
      setDraft(null);
      resetCrop();
      setCaptionText("");
      lastPresetTextRef.current = "";
      setStatusMsg(null);
      toast.success("Đã đăng Locket mới thành công!");
      onPosted();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setPosting(false);
    }
  }, [
    client,
    draft,
    posting,
    cropZoom,
    cropOffsetX,
    cropOffsetY,
    overlayMode,
    captionText,
    liveOverlayPayload,
    audienceMode,
    selectedRecipients,
    ffmpegStatus?.available,
    videoPriority,
    prependPostedMoment,
    resetCrop,
    toast,
    onPosted,
  ]);

  // Ctrl+Enter publishes immediately
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && draft && !posting) {
        e.preventDefault();
        void handlePublish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, posting, handlePublish]);

  // Pixel-exact crop geometry matching Canvas export
  const imageCropMetrics = useMemo(() => {
    if (!draft || draft.kind !== "image") return null;
    return computeSquareCropRect(draft.naturalWidth, draft.naturalHeight, {
      zoom: cropZoom,
      offsetX: cropOffsetX,
      offsetY: cropOffsetY,
    });
  }, [draft, cropZoom, cropOffsetX, cropOffsetY]);

  const canPanImage = Boolean(
    imageCropMetrics && (imageCropMetrics.maxDx > 1 || imageCropMetrics.maxDy > 1),
  );

  function handleCropPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!canPanImage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingCrop(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      offsetX: cropOffsetX,
      offsetY: cropOffsetY,
    };
  }

  function handleCropPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!draggingCrop || !dragStartRef.current || !imageCropMetrics || !frameRef.current) return;
    const boxSize = Math.max(1, frameRef.current.clientWidth);
    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;
    const pxToImg = imageCropMetrics.cropSide / boxSize;

    if (imageCropMetrics.maxDx > 0) {
      const nextX = dragStartRef.current.offsetX - (dx * pxToImg) / imageCropMetrics.maxDx;
      setCropOffsetX(Math.min(1, Math.max(-1, nextX)));
    }
    if (imageCropMetrics.maxDy > 0) {
      const nextY = dragStartRef.current.offsetY - (dy * pxToImg) / imageCropMetrics.maxDy;
      setCropOffsetY(Math.min(1, Math.max(-1, nextY)));
    }
  }

  function handleCropPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!draggingCrop) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingCrop(false);
    dragStartRef.current = null;
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 p-4 md:p-6 lg:grid-cols-[448px_1fr]">
      {/* Left: Square 1:1 Darkroom Viewfinder, Interactive Crop & Capture */}
      <div className="min-w-0 space-y-4">
        <div className="relative mx-auto w-full max-w-[448px]">
          {isNoel && !draft && !webcamActive ? (
            <NoelCardSnowDrift insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.88} />
          ) : null}
          {isTet && !draft && !webcamActive ? (
            <TetCardConfetti
              insetClass="inset-x-6 w-[calc(100%-48px)]"
              svgHeight={6}
              opacity={0.88}
            />
          ) : null}
          <div
            ref={frameRef}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) void processFile(f);
            }}
            onPointerDown={draft?.kind === "image" ? handleCropPointerDown : undefined}
            onPointerMove={draft?.kind === "image" ? handleCropPointerMove : undefined}
            onPointerUp={draft?.kind === "image" ? handleCropPointerUp : undefined}
            onPointerCancel={draft?.kind === "image" ? handleCropPointerUp : undefined}
            className={`kf-surface relative aspect-square w-full select-none overflow-hidden rounded-[var(--radius-frame)] border bg-[var(--bg-surface)] ${
              draft
                ? "border-[var(--border-strong)]"
                : isNoel
                  ? "border-dashed border-[rgba(224,240,255,0.28)]"
                  : isTet
                    ? "border-dashed border-[rgba(255,201,77,0.28)]"
                    : "border-dashed border-[var(--border-strong)]"
            } ${
              draft?.kind === "image" && canPanImage
                ? draggingCrop
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : ""
            }`}
          >
            {isNoel && !draft && !webcamActive ? <NoelCornerFrost /> : null}
            {isTet && !draft && !webcamActive ? <TetBlossomCorner /> : null}
            {webcamActive ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full object-cover ${mirrorCamera ? "-scale-x-100" : ""}`}
              />
            ) : draft ? (
              draft.kind === "image" && imageCropMetrics ? (
                <>
                  <img
                    src={draft.previewUrl}
                    alt="Xem trước Locket"
                    draggable={false}
                    style={{
                      width: `${(draft.naturalWidth / imageCropMetrics.cropSide) * 100}%`,
                      height: `${(draft.naturalHeight / imageCropMetrics.cropSide) * 100}%`,
                      left: `${(-imageCropMetrics.sx / imageCropMetrics.cropSide) * 100}%`,
                      top: `${(-imageCropMetrics.sy / imageCropMetrics.cropSide) * 100}%`,
                    }}
                    className="pointer-events-none absolute max-w-none select-none"
                  />
                  {/* Subtle rule-of-thirds viewfinder lines while dragging */}
                  {draggingCrop ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
                    >
                      <div className="border-b border-r border-white/25" />
                      <div className="border-b border-r border-white/25" />
                      <div className="border-b border-white/25" />
                      <div className="border-b border-r border-white/25" />
                      <div className="border-b border-r border-white/25" />
                      <div className="border-b border-white/25" />
                      <div className="border-r border-white/25" />
                      <div className="border-r border-white/25" />
                      <div />
                    </div>
                  ) : null}
                </>
              ) : draft.kind === "video" ? (
                <video
                  src={draft.previewUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : null
            ) : pendingLargeVideo ? (
              <video
                src={pendingLargeVideo.previewUrl}
                controls
                playsInline
                className="h-full w-full object-cover"
              >
                <track kind="captions" />
              </video>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]">
                  <ImagePlus className="h-7 w-7" />
                </div>
                <div className="font-display text-base font-bold">
                  Kéo thả ảnh hoặc video vào khung ngắm
                </div>
                <p className="max-w-xs text-xs leading-relaxed text-[var(--text-secondary)]">
                  Nhấn <span className="font-mono-code text-[var(--accent-amber)]">Ctrl+V</span> để
                  dán ảnh từ Clipboard, chọn file từ máy, hoặc bật Webcam bên dưới.
                </p>
              </div>
            )}

            {/* Clear Draft button */}
            {draft || pendingLargeVideo ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDraft(null);
                  setPendingLargeVideo(null);
                  resetCrop();
                  setStatusMsg(null);
                }}
                aria-label="Xóa ảnh hoặc video đang soạn"
                title="Bỏ media hiện tại"
                className="absolute right-3 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/78 text-white transition hover:bg-black/92"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}

            {/* Pan hint badge for still photos */}
            {draft?.kind === "image" && canPanImage && !draggingCrop ? (
              <div className="pointer-events-none absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/78 px-2.5 py-1 text-[11px] font-medium text-white/90">
                <Move className="h-3 w-3 text-[var(--accent-amber)]" />
                <span>Kéo để căn khung</span>
              </div>
            ) : null}

            {/* Live Caption Overlay Preview */}
            {liveOverlayPayload && (draft || webcamActive) ? (
              <div className="pointer-events-none absolute inset-x-3 bottom-4 z-20 flex justify-center">
                <OverlayPill
                  overlays={[
                    {
                      overlayType: "caption",
                      overlayId: liveOverlayPayload.overlay_id,
                      altText: liveOverlayPayload.alt_text,
                      text: liveOverlayPayload.data.text,
                      raw: liveOverlayPayload as unknown as Record<string, unknown>,
                    },
                  ]}
                />
              </div>
            ) : null}
          </div>
        </div>

        {/* Interactive Zoom Slider for Still Photo Framing */}
        {draft?.kind === "image" ? (
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
            <ZoomIn className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
            <span className="shrink-0 font-medium text-[var(--text-secondary)]">Thu phóng</span>
            <input
              type="range"
              min={1}
              max={2.5}
              step={0.05}
              value={cropZoom}
              onChange={(e) => setCropZoom(Number(e.target.value))}
              aria-label="Phóng to vùng cắt ảnh 1:1"
              className="min-w-0 flex-1 accent-[var(--accent-amber)]"
            />
            <span className="w-10 text-right font-mono-code text-[11px] text-[var(--text-primary)] tabular-nums">
              {cropZoom.toFixed(1)}×
            </span>
            {cropZoom > 1 || cropOffsetX !== 0 || cropOffsetY !== 0 ? (
              <button
                type="button"
                onClick={resetCrop}
                title="Đặt lại khung cắt mặc định"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Đặt lại</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Inline Trim & 1:1 Compress Panel when dropping a >6MB video */}
        {pendingLargeVideo ? (
          <div className="space-y-3 rounded-2xl border border-[var(--border-amber)] bg-[var(--bg-surface)] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--accent-amber)]">
              <span className="inline-flex items-center gap-1.5">
                <Scissors className="h-3.5 w-3.5" />
                <span>Cắt đoạn &amp; nén vuông 1:1 (&lt; 6 MB)</span>
              </span>
              <span className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                {(pendingLargeVideo.rawBytes.byteLength / (1024 * 1024)).toFixed(1)} MB
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="block text-[11px] text-[var(--text-secondary)]">
                  Bắt đầu từ (giây)
                </span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={trimStartSec}
                  onChange={(e) => setTrimStartSec(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono-code text-xs"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[var(--text-secondary)]">
                  Độ dài đoạn cắt
                </span>
                <select
                  value={trimDurationSec}
                  onChange={(e) => setTrimDurationSec(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs"
                >
                  <option value={10}>10 giây (nét tối đa)</option>
                  <option value={15}>15 giây (khuyên dùng)</option>
                  <option value={30}>30 giây</option>
                  <option value={60}>60 giây</option>
                  <option value={0}>Toàn bộ video</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={Boolean(compressState)}
              onClick={() => void handleCompressPendingLargeVideo()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-amber)] py-2 text-xs font-bold text-[var(--accent-ink)] transition hover:bg-[var(--accent-amber-hover)] disabled:opacity-50"
            >
              <Scissors className="h-3.5 w-3.5" />
              <span>Cắt 1:1 &amp; Nén chuẩn Locket ngay</span>
            </button>
          </div>
        ) : null}

        {/* Capture Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processFile(f);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--border-amber)]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Chọn Ảnh / Video</span>
          </button>

          {ffmpegStatus?.available ? (
            <button
              type="button"
              onClick={() => void handleTauriPickAndCompressVideo()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--border-amber)]"
            >
              <Video className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
              <span>Nén Video FFmpeg &lt;6MB</span>
            </button>
          ) : null}

          {!webcamActive ? (
            <button
              type="button"
              onClick={() => void startWebcam()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-amber)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber-soft)]"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Mở Webcam</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void captureWebcamPhoto()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-amber)] px-3.5 py-2 text-xs font-bold text-[var(--accent-ink)]"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Chụp ảnh</span>
              </button>
              <button
                type="button"
                onClick={toggleWebcamRecording}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                  recording
                    ? "bg-red-500 text-white"
                    : "border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-white"
                }`}
              >
                <Square className="h-3.5 w-3.5" />
                <span>{recording ? "Dừng quay" : "Quay Video"}</span>
              </button>
              <button
                type="button"
                aria-label="Lật gương camera"
                onClick={() => setMirrorCamera((m) => !m)}
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)]"
              >
                <FlipHorizontal className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        {/* FFmpeg Priority Controls (only when installed) */}
        {ffmpegStatus?.available ? (
          <div className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
              <span>Ưu tiên nén FFmpeg:</span>
            </span>
            <div className="flex gap-1">
              {(["balanced", "video", "audio"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setVideoPriority(p)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    videoPriority === p
                      ? "bg-[var(--accent-amber)] text-[var(--accent-ink)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {p === "balanced" ? "Cân bằng" : p === "video" ? "Nét hình" : "Âm thanh"}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {compressState ? (
          <div className="space-y-1.5 rounded-xl border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] p-3 text-xs">
            <div className="flex justify-between font-medium text-[var(--accent-amber)]">
              <span>{compressState.label}</span>
              <span className="font-mono-code tabular-nums">{compressState.percent}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
              <div
                className="h-full bg-[var(--accent-amber)] transition-all"
                style={{ width: `${compressState.percent}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Right: Caption Presets (158+), Custom Gradient & Audience */}
      <div className="relative min-w-0">
        {isNoel ? (
          <NoelCardSnowDrift insetClass="inset-x-6 w-[calc(100%-48px)]" opacity={0.9} />
        ) : null}
        {isTet ? (
          <TetCardConfetti insetClass="inset-x-6 w-[calc(100%-48px)]" svgHeight={6} opacity={0.9} />
        ) : null}
        <div className="kf-surface relative flex h-full min-w-0 flex-col justify-between gap-5 overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-5">
          {isNoel ? <NoelCornerFrost /> : null}
          {isTet ? <TetBlossomCorner /> : null}
          <div className="relative z-10 space-y-5">
            {/* Smart Overlay Mode Switcher */}
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1">
                {(
                  [
                    { id: "caption", label: "Chữ & Mẫu", icon: Sparkles },
                    { id: "music", label: "Nhạc", icon: Music2 },
                    { id: "review", label: "Đánh giá ★", icon: Star },
                    { id: "time", label: "Đồng hồ", icon: Clock },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = overlayMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setOverlayMode(m.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                        active
                          ? "border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {overlayMode === "caption" ? (
                <div>
                  <label
                    htmlFor="studio-caption"
                    className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Chú thích / Caption
                  </label>
                  <input
                    id="studio-caption"
                    type="text"
                    value={captionText}
                    onChange={(e) => setCaptionText(e.target.value)}
                    placeholder="Nhập chú thích tùy ý (hoặc chọn preset bên dưới)..."
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
                  />
                </div>
              ) : overlayMode === "music" ? (
                <div className="space-y-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Thẻ Đang nghe nhạc (Spotify / YouTube / Apple Music)
                    </span>
                    {isTauriRuntime() ? (
                      <button
                        type="button"
                        disabled={detectingMusic}
                        onClick={() => void handleDetectNowPlaying()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-amber)] bg-[var(--accent-amber-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-amber)] transition hover:bg-[var(--accent-amber)] hover:text-[var(--accent-ink)] disabled:opacity-50"
                      >
                        <Music2 className="h-3 w-3" />
                        <span>{detectingMusic ? "Đang dò..." : "Bắt nhạc đang phát"}</span>
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={musicTitle}
                      onChange={(e) => setMusicTitle(e.target.value)}
                      placeholder="Tên bài hát..."
                      aria-label="Tên bài hát"
                      className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={musicArtist}
                      onChange={(e) => setMusicArtist(e.target.value)}
                      placeholder="Ca sĩ / Nghệ sĩ..."
                      aria-label="Tên nghệ sĩ"
                      className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                  </div>
                </div>
              ) : overlayMode === "review" ? (
                <div className="space-y-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Thẻ Đánh giá Sao (Review)
                    </span>
                    <div className="flex items-center gap-1">
                      {STUDIO_REVIEW_STARS.map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewStars(star)}
                          aria-label={`Chọn ${star} sao`}
                          className={`text-lg leading-none transition hover:scale-110 ${
                            star <= reviewStars ? "text-[var(--accent-amber)]" : "text-white/25"
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Nhận xét ngắn cho quán ăn / bộ phim / khoảnh khắc..."
                    aria-label="Nhận xét đánh giá"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Thẻ Giờ hiện tại (Live Timestamp)
                  </div>
                  <input
                    type="text"
                    value={timeCustomLabel}
                    onChange={(e) => setTimeCustomLabel(e.target.value)}
                    placeholder="Để trống để tự lấy giờ hiện tại (vd 19:45)..."
                    aria-label="Nhãn giờ tùy chỉnh"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Custom Gradient Toggle */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={useCustomGradient}
                    onChange={(e) => setUseCustomGradient(e.target.checked)}
                    className="accent-[var(--accent-amber)]"
                  />
                  <span>Tùy chỉnh màu nền Gradient &amp; Emoji</span>
                </label>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customIcon}
                    onChange={(e) => setCustomIcon(e.target.value)}
                    placeholder="Emoji (vd 🔥)"
                    aria-label="Emoji tùy chọn"
                    className="w-24 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 text-xs"
                  />
                  <input
                    type="color"
                    value={customColorA}
                    onChange={(e) => setCustomColorA(e.target.value)}
                    aria-label="Màu gradient 1"
                    className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent"
                  />
                  <input
                    type="color"
                    value={customColorB}
                    onChange={(e) => setCustomColorB(e.target.value)}
                    aria-label="Màu gradient 2"
                    className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent"
                  />
                </div>
              </div>

              {isNoel ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <NoelSnowflakeMark className="h-3 w-3 text-[#cfe4fc]/75" />
                    <span>Phối màu Noel:</span>
                  </span>
                  {NOEL_STUDIO_GRADIENTS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setUseCustomGradient(true);
                        setCustomColorA(g.colors[0]);
                        setCustomColorB(g.colors[1]);
                        setCustomIcon(g.icon);
                      }}
                      style={{
                        background: `linear-gradient(135deg, ${g.colors[0]}, ${g.colors[1]})`,
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-white/18 px-2.5 py-0.5 text-[11px] font-medium text-white transition hover:scale-[1.03] hover:border-white/40"
                    >
                      <span>{g.icon}</span>
                      <span>{g.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {isTet ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <TetBlossomMark className="h-3 w-3 text-[#ffe9b3]/80" />
                    <span>Phối màu Tết:</span>
                  </span>
                  {TET_STUDIO_GRADIENTS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setUseCustomGradient(true);
                        setCustomColorA(g.colors[0]);
                        setCustomColorB(g.colors[1]);
                        setCustomIcon(g.icon);
                      }}
                      style={{
                        background: `linear-gradient(135deg, ${g.colors[0]}, ${g.colors[1]})`,
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-white/18 px-2.5 py-0.5 text-[11px] font-medium text-white transition hover:scale-[1.03] hover:border-white/40"
                    >
                      <span>{g.icon}</span>
                      <span>{g.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* 158+ Caption Presets Library */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                  <span>Thư viện Preset ({allPresets.length} mẫu)</span>
                </span>
                <input
                  type="search"
                  value={presetSearch}
                  onChange={(e) => setPresetSearch(e.target.value)}
                  placeholder="Tìm preset..."
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1 text-xs focus:border-[var(--accent-amber)] focus:outline-none"
                />
              </div>

              <div className="kf-no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                {sections.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setActiveSection(sec)}
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      activeSection === sec
                        ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {sec === "ALL" ? "Tất cả" : sec}
                  </button>
                ))}
              </div>

              <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5">
                {filteredPresets.map((preset) => {
                  const active = selectedPresetKey === preset.key && !useCustomGradient;
                  const bg =
                    preset.colors.length >= 2
                      ? `linear-gradient(135deg, ${preset.colors[0]}, ${preset.colors[1]})`
                      : "#1b1b22";
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => {
                        setSelectedPresetKey(preset.key);
                        setUseCustomGradient(false);
                        const nextText = preset.text ?? "";
                        if (!captionText.trim() || captionText === lastPresetTextRef.current) {
                          setCaptionText(nextText);
                          lastPresetTextRef.current = nextText;
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "ring-2 ring-[var(--accent-amber)]"
                          : "opacity-90 hover:opacity-100"
                      }`}
                      style={{
                        background: bg,
                        color: preset.text_color || "#FFFFFF",
                      }}
                    >
                      {preset.icon ? <span>{preset.icon}</span> : null}
                      <span>{preset.text || preset.key}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Audience Picker */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">Người nhận</div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "all", label: "Tất cả bạn bè" },
                    { id: "selected", label: `Chọn riêng (${selectedRecipients.length})` },
                    { id: "self", label: "Chỉ mình tôi" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAudienceMode(opt.id)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      audienceMode === opt.id
                        ? "border-[var(--border-amber)] bg-[var(--accent-amber-soft)] text-[var(--accent-amber)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {audienceMode === "selected" ? (
                <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5">
                  {friends.length > 6 ? (
                    <input
                      type="search"
                      value={recipientQuery}
                      onChange={(e) => setRecipientQuery(e.target.value)}
                      placeholder="Tìm tên bạn bè..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-amber)] focus:outline-none"
                    />
                  ) : null}
                  <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                    {filteredFriends.map((f) => {
                      const chosen = selectedRecipients.includes(f.uid);
                      return (
                        <button
                          key={f.uid}
                          type="button"
                          onClick={() =>
                            setSelectedRecipients((prev) =>
                              chosen ? prev.filter((x) => x !== f.uid) : [...prev, f.uid],
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition ${
                            chosen
                              ? "border-[var(--border-amber)] bg-[var(--accent-amber)] font-semibold text-[var(--accent-ink)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {chosen ? <Check className="h-3 w-3" /> : null}
                          <span>{f.profile?.displayName ?? f.uid.slice(0, 6)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Status & Publish CTA */}
          <div className="relative z-10 space-y-3 border-t border-[var(--border-hairline)] pt-4">
            {statusMsg ? (
              <div className="text-xs text-[var(--accent-amber)]">{statusMsg}</div>
            ) : null}
            {errorMsg ? (
              <div className="rounded-xl border border-red-500/35 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--danger)]">
                {errorMsg}
              </div>
            ) : null}

            <button
              type="button"
              disabled={!draft || posting}
              onClick={() => void handlePublish()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-amber)] py-3 text-sm font-bold text-[var(--accent-ink)] shadow-[0_10px_28px_rgba(255,184,0,0.22)] transition hover:bg-[var(--accent-amber-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)] disabled:shadow-none"
            >
              <Send className="h-4 w-4" />
              <span>{posting ? "Đang gửi Locket..." : "Đăng lên Locket"}</span>
              {draft && !posting ? (
                <kbd className="ml-1 hidden rounded-md bg-black/15 px-1.5 py-0.5 font-mono-code text-[10px] font-semibold sm:inline">
                  Ctrl+Enter
                </kbd>
              ) : null}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
