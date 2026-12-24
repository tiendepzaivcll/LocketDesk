import rawPresets from "../data/caption-presets.json" with { type: "json" };
import { type Int64Value, wrapInt64 } from "../protocol/protobuf.ts";

interface RawPresetEntry {
  overlay_id: string;
  type: string;
  text: string;
  icon: string | null;
  colors: string[];
  text_color: string;
  max_lines: number;
  section: string;
}

export interface CaptionPreset extends RawPresetEntry {
  key: string;
}

export interface BuildOverlayOptions {
  text?: string;
  noteType?: string;
  icon?: string | null;
  colors?: string[];
  textColor?: string;
}

export interface BuildMusicOverlayOptions {
  songTitle: string;
  artist?: string;
  colors?: string[];
  textColor?: string;
}

export interface BuildReviewOverlayOptions {
  rating: number;
  comment?: string;
  colors?: string[];
  textColor?: string;
}

export interface BuildTimeOverlayOptions {
  date?: Date;
  label?: string;
  colors?: string[];
  textColor?: string;
}

export interface LocketOverlayPayload {
  overlay_type: "caption";
  overlay_id: string;
  alt_text: string;
  data: {
    text: string;
    type: string;
    text_color: string;
    max_lines: Int64Value;
    background: {
      material_blur: "ultra_thin" | "regular";
      colors: string[];
    };
    icon?: {
      data: string;
      type: "emoji" | "sf_symbol" | "image";
    };
    payload?: Record<string, unknown>;
  };
}

const PRESET_MAP: Record<string, CaptionPreset> = {};
for (const [key, entry] of Object.entries(rawPresets as Record<string, RawPresetEntry>)) {
  PRESET_MAP[key] = { key, ...entry };
}

export function getCaptionPresets(): CaptionPreset[] {
  return Object.values(PRESET_MAP);
}

export function getCaptionPreset(key: string): CaptionPreset | undefined {
  const cleanKey = key.replace(/^caption:/, "");
  return PRESET_MAP[cleanKey];
}

export function getCaptionSections(): string[] {
  const seen = new Set<string>();
  for (const preset of Object.values(PRESET_MAP)) {
    if (preset.section) {
      seen.add(preset.section);
    }
  }
  return Array.from(seen);
}

/**
 * Constructs an authentic Locket caption/note overlay payload for `postMomentV2`.
 */
export function buildCaptionOverlay(options: BuildOverlayOptions = {}): LocketOverlayPayload {
  const noteType = options.noteType ?? "standard";
  const preset = getCaptionPreset(noteType);

  const finalText = options.text && options.text.length > 0 ? options.text : (preset?.text ?? "");
  const finalColors = options.colors !== undefined ? options.colors : (preset?.colors ?? []);
  const finalTextColor = options.textColor ?? preset?.text_color ?? "#FFFFFFE6";
  const finalIcon = options.icon !== undefined ? options.icon : (preset?.icon ?? null);

  let targetOverlayId: string;
  let dataType: string;

  if (noteType === "standard") {
    targetOverlayId = "caption:standard";
    dataType = "standard";
  } else if (preset?.overlay_id) {
    targetOverlayId = preset.overlay_id;
    dataType = preset.type || "static_content";
  } else if (noteType.startsWith("caption:")) {
    targetOverlayId = noteType;
    dataType = noteType.slice("caption:".length) || "static_content";
  } else {
    targetOverlayId = `caption:${noteType}`;
    dataType = noteType;
  }

  const isSingleLine =
    Boolean(preset) ||
    dataType === "static_content" ||
    dataType === "streak" ||
    dataType === "time" ||
    dataType === "review";

  const data: LocketOverlayPayload["data"] = {
    text: finalText,
    type: dataType,
    text_color: finalTextColor,
    max_lines: wrapInt64(isSingleLine ? 1 : 4),
    background: {
      material_blur: finalColors.length === 0 ? "ultra_thin" : "regular",
      colors: finalColors,
    },
  };

  if (finalIcon && finalIcon.trim().length > 0) {
    data.icon = {
      data: finalIcon,
      type: "emoji",
    };
  }

  return {
    overlay_type: "caption",
    overlay_id: targetOverlayId,
    alt_text: finalIcon ? `${finalIcon} ${finalText}`.trim() : finalText,
    data,
  };
}

/**
 * Constructs an authentic Locket `caption:music` Now Playing overlay payload.
 */
export function buildMusicOverlay(options: BuildMusicOverlayOptions): LocketOverlayPayload {
  const song = options.songTitle.trim() || "Đang nghe nhạc";
  const artist = (options.artist ?? "").trim();
  const display = artist ? `${song} — ${artist}` : song;
  const colors = options.colors ?? ["#15803D", "#064E3B"];
  const textColor = options.textColor ?? "#FFFFFF";

  return {
    overlay_type: "caption",
    overlay_id: "caption:music",
    alt_text: `music.note ${display}`,
    data: {
      text: display,
      type: "music",
      text_color: textColor,
      max_lines: wrapInt64(1),
      background: {
        material_blur: colors.length === 0 ? "ultra_thin" : "regular",
        colors,
      },
      icon: {
        data: "music.note",
        type: "sf_symbol",
      },
      payload: {
        song_title: song,
        ...(artist ? { artist } : {}),
      },
    },
  };
}

/**
 * Constructs an authentic Locket `caption:review` 1-5 Star Review overlay payload.
 */
export function buildReviewOverlay(options: BuildReviewOverlayOptions): LocketOverlayPayload {
  const rating = Math.min(5, Math.max(1, Math.round(options.rating || 5)));
  const comment = (options.comment ?? "").trim();
  const text = comment ? `★${rating} ${comment}` : `★${rating}`;
  const colors = options.colors ?? [];
  const textColor = options.textColor ?? "#FFFFFF";

  return {
    overlay_type: "caption",
    overlay_id: "caption:review",
    alt_text: text,
    data: {
      text,
      type: "review",
      text_color: textColor,
      max_lines: wrapInt64(1),
      background: {
        material_blur: colors.length === 0 ? "ultra_thin" : "regular",
        colors,
      },
      icon: {
        data: "star.fill",
        type: "sf_symbol",
      },
      payload: {
        rating,
        ...(comment ? { comment } : {}),
      },
    },
  };
}

/**
 * Constructs an authentic Locket `caption:time` live timestamp overlay payload.
 */
export function buildTimeOverlay(options: BuildTimeOverlayOptions = {}): LocketOverlayPayload {
  const d = options.date ?? new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const formatted = (options.label ?? "").trim() || `${hh}:${mm}`;
  const colors = options.colors ?? [];
  const textColor = options.textColor ?? "#FFFFFFE6";

  return {
    overlay_type: "caption",
    overlay_id: "caption:time",
    alt_text: `clock.fill ${formatted}`,
    data: {
      text: formatted,
      type: "time",
      text_color: textColor,
      max_lines: wrapInt64(1),
      background: {
        material_blur: colors.length === 0 ? "ultra_thin" : "regular",
        colors,
      },
      icon: {
        data: "clock.fill",
        type: "sf_symbol",
      },
    },
  };
}
