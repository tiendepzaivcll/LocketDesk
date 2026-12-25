import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react";
import type * as React from "react";

/* ============================================================
 * Tet Xuân 2027 — festive decoration set
 * Palette: lacquer crimson #E8434A / apricot gold #FFC94D / jade #58B08C / blossom #FFB3C1
 * All animations are compositor-only (transform/opacity) and auto-pause via
 * html.kf-anim-paused (defined in global.css alongside the Noel snowfall rules).
 * ============================================================ */

/**
 * Whisper-soft golden confetti / peach-blossom petal rain, strictly inside the sidebar rail.
 * Mirrors NoelSidebarSnow's two-layer parallax structure but with warm gold & blossom hues.
 */
interface TetPetalSpec {
  id: string;
  left: string;
  size: number;
  opacity: number;
  duration: number;
  delay: number;
  drift: number;
  tint: string;
}

const TET_PETALS: readonly TetPetalSpec[] = [
  // Far layer (small, dim, slow)
  {
    id: "tp-d1",
    left: "12%",
    size: 2.2,
    opacity: 0.14,
    duration: 26,
    delay: -4,
    drift: 7,
    tint: "#FFC94D",
  },
  {
    id: "tp-d2",
    left: "36%",
    size: 2.4,
    opacity: 0.15,
    duration: 23,
    delay: -11,
    drift: -8,
    tint: "#FFB3C1",
  },
  {
    id: "tp-d3",
    left: "62%",
    size: 2.3,
    opacity: 0.14,
    duration: 27,
    delay: -17,
    drift: 7,
    tint: "#FFC94D",
  },
  {
    id: "tp-d4",
    left: "86%",
    size: 2.4,
    opacity: 0.15,
    duration: 24,
    delay: -7,
    drift: -7,
    tint: "#FFB3C1",
  },
  // Near layer (bigger, brighter, faster)
  {
    id: "tp-n1",
    left: "22%",
    size: 3.4,
    opacity: 0.3,
    duration: 15,
    delay: -2,
    drift: 10,
    tint: "#FFC94D",
  },
  {
    id: "tp-n2",
    left: "48%",
    size: 3.6,
    opacity: 0.32,
    duration: 16.5,
    delay: -12,
    drift: -9,
    tint: "#FFB3C1",
  },
  {
    id: "tp-n3",
    left: "72%",
    size: 3.2,
    opacity: 0.28,
    duration: 14,
    delay: -8,
    drift: 8,
    tint: "#FFC94D",
  },
  {
    id: "tp-n4",
    left: "92%",
    size: 3,
    opacity: 0.26,
    duration: 17.5,
    delay: -14,
    drift: -7,
    tint: "#FFB3C1",
  },
];

export function TetSidebarPetals() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [contain:strict]"
    >
      {TET_PETALS.map((p) => {
        const style: CSSProperties = {
          left: p.left,
          top: "-10px",
          width: `${p.size}px`,
          height: `${p.size * 0.72}px`,
          opacity: p.opacity,
          animationDuration: `${p.duration}s`,
          animationDelay: `${p.delay}s`,
          backgroundColor: p.tint,
          ["--snow-drift" as string]: `${p.drift}px`,
        };
        return <span key={p.id} style={style} className="kf-tet-petal absolute rounded-[50%]" />;
      })}
    </div>
  );
}

const HEADER_TET_PETALS: readonly TetPetalSpec[] = [
  {
    id: "ht-1",
    left: "16%",
    size: 2.6,
    opacity: 0.2,
    duration: 9,
    delay: -1.5,
    drift: 8,
    tint: "#FFC94D",
  },
  {
    id: "ht-2",
    left: "44%",
    size: 2.9,
    opacity: 0.22,
    duration: 10,
    delay: -4.5,
    drift: 9,
    tint: "#FFB3C1",
  },
  {
    id: "ht-3",
    left: "70%",
    size: 2.4,
    opacity: 0.18,
    duration: 9.5,
    delay: -6.2,
    drift: 7,
    tint: "#FFC94D",
  },
  {
    id: "ht-4",
    left: "90%",
    size: 2.7,
    opacity: 0.21,
    duration: 10.5,
    delay: -3.2,
    drift: 8,
    tint: "#FFB3C1",
  },
];

export function TetHeaderPetals() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [contain:strict]"
    >
      {HEADER_TET_PETALS.map((p) => {
        const style: CSSProperties = {
          left: p.left,
          top: "-4px",
          width: `${p.size}px`,
          height: `${p.size * 0.72}px`,
          opacity: p.opacity,
          animationDuration: `${p.duration}s`,
          animationDelay: `${p.delay}s`,
          backgroundColor: p.tint,
        };
        return (
          <span key={p.id} style={style} className="kf-tet-petal-top absolute rounded-[50%]" />
        );
      })}
    </div>
  );
}

/**
 * Glowing red lantern garland strung across the top edge of the Sidebar rail.
 * Three hanging lanterns with soft warm inner glow and gold tassels.
 */
export function TetLanternLights({ collapsed = false }: { collapsed?: boolean }) {
  const uid = useId();
  const glowId = `kf-tet-lantern-glow-${uid}`;
  const bulbs = collapsed ? 2 : 3;
  const viewBox = collapsed ? "0 0 74 26" : "0 0 240 26";

  const lanternXs = collapsed ? [20, 54] : [42, 120, 198];
  const wirePath = collapsed ? "M0,4 Q37,14 74,4" : "M0,4 Q40,16 80,10 T160,12 T240,4";

  return (
    <svg
      aria-hidden="true"
      viewBox={viewBox}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[26px] w-full"
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor="#FFD97A" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#E8434A" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#B3252E" stopOpacity="0.85" />
        </radialGradient>
      </defs>
      {/* Hanging wire */}
      <path d={wirePath} fill="none" stroke="rgba(255,201,77,0.2)" strokeWidth="0.8" />
      {Array.from({ length: bulbs }, (_, i) => {
        const x = lanternXs[i] ?? 42;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static decorative lanterns, fixed positions
          <g key={`tet-lantern-${i}`}>
            {/* Hanger cord */}
            <line x1={x} y1={8} x2={x} y2={12} stroke="rgba(255,201,77,0.4)" strokeWidth="0.7" />
            {/* Cap */}
            <rect
              x={x - 2.4}
              y={11}
              width="4.8"
              height="1.6"
              rx="0.6"
              fill="#FFC94D"
              opacity="0.85"
            />
            {/* Lantern body */}
            <ellipse cx={x} cy={18} rx="4.4" ry="5.2" fill={`url(#${glowId})`} />
            {/* Ribs */}
            <path
              d={`M${x - 4.4},18 Q${x},16.4 ${x + 4.4},18 M${x - 3.6},14.6 Q${x},13.4 ${x + 3.6},14.6 M${x - 3.6},21.4 Q${x},22.6 ${x + 3.6},21.4`}
              fill="none"
              stroke="rgba(115,20,25,0.55)"
              strokeWidth="0.5"
            />
            {/* Gold sheen highlight */}
            <ellipse cx={x - 1.4} cy={16.4} rx="1.2" ry="1.8" fill="#FFD97A" opacity="0.5" />
            {/* Bottom cap + tassel */}
            <rect
              x={x - 1.8}
              y={23}
              width="3.6"
              height="1.4"
              rx="0.5"
              fill="#FFC94D"
              opacity="0.8"
            />
            <line
              x1={x}
              y1={24.4}
              x2={x}
              y2={26.6}
              stroke="#FFC94D"
              strokeWidth="0.8"
              opacity="0.75"
            />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * High-craft shaded red-Apricot festival cap for the logo corner — a Tet variant of the Santa hat:
 * crimson silk crown with gold trim band, jade tassel knot, and a tiny gold "Xuân" coin charm.
 */
export function TetFestivalCap({ className = "h-6 w-7" }: { className?: string }) {
  const uid = useId();
  const silkId = `kf-tet-cap-silk-${uid}`;
  const goldId = `kf-tet-cap-gold-${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 52"
      fill="none"
      className={`pointer-events-none drop-shadow-[0_3px_5px_rgba(0,0,0,0.5)] ${className}`}
    >
      <defs>
        <linearGradient id={silkId} x1="12" y1="6" x2="48" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF6B6B" />
          <stop offset="55%" stopColor="#E8434A" />
          <stop offset="100%" stopColor="#9E1F26" />
        </linearGradient>
        <linearGradient id={goldId} x1="6" y1="26" x2="46" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE29A" />
          <stop offset="60%" stopColor="#FFC94D" />
          <stop offset="100%" stopColor="#C98F1E" />
        </linearGradient>
      </defs>

      {/* Silk crown */}
      <path
        d="M9 32 C11 16, 23 5, 38 7 C48 8.4, 54 16.5, 55.5 26 C50.5 21.5, 45.5 20.5, 41 23 C42.5 28, 43.5 32.5, 44 37 Z"
        fill={`url(#${silkId})`}
      />
      {/* Specular silk highlight */}
      <path
        d="M15 26 C18 15, 26 9.5, 36.5 9.5 C31 11.5, 23.5 17.5, 20.5 27.5 Z"
        fill="#FFB3B3"
        opacity="0.3"
      />
      {/* Gold trim band hugging the corner */}
      <path
        d="M5 32.2 C10.5 28.8, 17 28, 24.5 29 C32.5 30, 39.5 32.6, 45.2 36.4 C47.8 38.1, 47.2 42.3, 44.2 43.2 C38.5 40.1, 31.8 37.6, 24 36.6 C16.8 35.7, 11 36.6, 7 39.1 C3.9 40.3, 2.5 33.9, 5 32.2 Z"
        fill={`url(#${goldId})`}
      />
      {/* Trim crease */}
      <path
        d="M7.5 37.6 C17.5 34, 32 35.6, 43.8 41.8"
        stroke="rgba(140,90,10,0.4)"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      {/* Jade knot */}
      <circle cx="55.5" cy="27.2" r="4.6" fill="#58B08C" />
      <circle cx="54" cy="25.6" r="1.4" fill="#8FD4B6" opacity="0.85" />
      {/* Gold coin charm on the knot */}
      <circle cx="55.5" cy="27.2" r="2.1" fill="#FFC94D" />
      <rect x="54.7" y="26.4" width="1.6" height="1.6" fill="#9E1F26" rx="0.2" />
    </svg>
  );
}

/**
 * Golden plum-blossom branch corner spray — the Tet signature. 1:1 fixed corner SVGs so the
 * branch never stretches. Blossoms + buds + thin lacquer branch lines.
 */
export function TetBlossomCorner({
  compact = false,
  corners = "diagonal",
}: {
  compact?: boolean;
  corners?: "diagonal" | "top-right";
}) {
  const uid = useId();
  const petalGradId = `kf-tet-blossom-${uid}`;
  const trSize = compact ? "h-12 w-12" : "h-24 w-24";
  const blSize = compact ? "h-10 w-10" : "h-20 w-20";

  const blossom = (cx: number, cy: number, r: number, rot: number, key: string) => (
    <g key={key} transform={`rotate(${rot} ${cx} ${cy})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse
          key={a}
          cx={cx}
          cy={cy - r * 0.62}
          rx={r * 0.42}
          ry={r * 0.62}
          fill={`url(#${petalGradId})`}
          transform={`rotate(${a} ${cx} ${cy})`}
        />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.3} fill="#FFC94D" />
      <circle cx={cx} cy={cy} r={r * 0.14} fill="#B3252E" />
    </g>
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 96 96"
        className={`absolute right-0 top-0 ${trSize}`}
        fill="none"
      >
        <defs>
          <radialGradient id={petalGradId} cx="50%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#FFDCE4" />
            <stop offset="60%" stopColor="#FFB3C1" />
            <stop offset="100%" stopColor="#F28CA0" />
          </radialGradient>
        </defs>
        {/* Warm corner glow */}
        <radialGradient id={`${petalGradId}-bg`} cx="94%" cy="6%" r="86%">
          <stop offset="0%" stopColor="#FFC94D" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#FFC94D" stopOpacity="0" />
        </radialGradient>
        <rect width="96" height="96" fill={`url(#${petalGradId}-bg)`} />
        {/* Lacquer branch */}
        <g stroke="#7A4A32" strokeLinecap="round" opacity="0.55">
          <path d="M95 4 L72 20 M80 15 L74 10 M84 12 L88 16" fill="none" strokeWidth="0.9" />
          <path d="M93 8 L70 34 M78 26 L82 30" fill="none" strokeWidth="0.7" />
        </g>
        {/* Blossoms */}
        {blossom(74, 18, 4.6, 12, "tr-b1")}
        {blossom(84, 10, 3.4, -20, "tr-b2")}
        {blossom(70, 34, 3.8, 30, "tr-b3")}
        {/* Buds */}
        <g fill="#F28CA0" opacity="0.8">
          <circle cx="90" cy="20" r="1.5" />
          <circle cx="64" cy="26" r="1.2" />
          <circle cx="88" cy="30" r="1.1" />
        </g>
        {/* Scattered petals */}
        <g fill="#FFB3C1" opacity="0.45">
          <ellipse cx="82" cy="24" rx="1.4" ry="0.9" transform="rotate(24 82 24)" />
          <ellipse cx="62" cy="14" rx="1.2" ry="0.8" transform="rotate(-14 62 14)" />
          <ellipse cx="76" cy="40" rx="1.3" ry="0.85" transform="rotate(40 76 40)" />
        </g>
      </svg>

      {corners === "diagonal" ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 96 96"
          className={`absolute bottom-0 left-0 ${blSize}`}
          fill="none"
        >
          <defs>
            <radialGradient id={`${petalGradId}-bg2`} cx="6%" cy="94%" r="82%">
              <stop offset="0%" stopColor="#FFC94D" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#FFC94D" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="96" height="96" fill={`url(#${petalGradId}-bg2)`} />
          <g stroke="#7A4A32" strokeLinecap="round" opacity="0.45">
            <path d="M3 92 L22 78 M14 84 L10 88 M18 81 L22 85" fill="none" strokeWidth="0.8" />
          </g>
          {blossom(20, 80, 3.6, -10, "bl-b1")}
          <g fill="#F28CA0" opacity="0.7">
            <circle cx="10" cy="88" r="1.3" />
            <circle cx="30" cy="90" r="1.1" />
          </g>
        </svg>
      ) : null}
    </div>
  );
}

/**
 * Organic, non-repeating golden "confetti drift" — a festive ridge of tiny gold/jade/blossom
 * confetti bits resting along the top edge of any card, modal, composer, or floating widget.
 * Reuses the procedural monotone-spline ridge shape from NoelDecorations but rendered as a
 * confetti band instead of snow.
 */
function TetConfettiDriftSvg({
  insetClass,
  svgHeight,
  opacity = 0.9,
  compact = false,
  seedKey,
}: {
  insetClass: string;
  svgHeight: number;
  opacity?: number;
  compact?: boolean;
  seedKey?: string | undefined;
}) {
  const uid = useId();
  const { ref, width } = useMeasuredWidth(compact ? 48 : 320);

  const bits = useMemo(() => {
    const baseSeed = hashSeed(seedKey ?? uid);
    const rand = createMulberry32(baseSeed);
    const count = compact ? 14 : 26;
    const colors = ["#FFC94D", "#E8434A", "#FFB3C1", "#58B08C", "#FFD97A"];
    const out: {
      x: number;
      y: number;
      w: number;
      h: number;
      rot: number;
      color: string;
      op: number;
    }[] = [];
    for (let i = 0; i < count; i += 1) {
      const x = (i / count) * width + rand() * (width / count) * 0.8;
      const y = 2.5 + rand() * 4;
      out.push({
        x,
        y,
        w: 1.4 + rand() * 1.8,
        h: 0.9 + rand() * 1.1,
        rot: rand() * 360,
        color: colors[Math.floor(rand() * colors.length)] ?? "#FFC94D",
        op: 0.5 + rand() * 0.5,
      });
    }
    return out;
  }, [uid, seedKey, width, compact]);

  return (
    <svg
      ref={ref}
      aria-hidden="true"
      viewBox={`0 0 ${Math.max(28, width)} ${svgHeight}`}
      style={{
        top: "-8px",
        height: `${svgHeight}px`,
        opacity,
      }}
      className={`pointer-events-none absolute z-20 overflow-visible ${insetClass}`}
    >
      {bits.map((b) => (
        <rect
          key={`${b.x.toFixed(2)}-${b.y.toFixed(2)}-${b.rot}`}
          x={b.x}
          y={b.y}
          width={b.w}
          height={b.h}
          rx={0.4}
          fill={b.color}
          opacity={b.op}
          transform={`rotate(${b.rot} ${b.x + b.w / 2} ${b.y + b.h / 2})`}
        />
      ))}
    </svg>
  );
}

function useMeasuredWidth(fallbackWidth: number) {
  const ref = useReactRef();
  const [width, setWidth] = useStateWidth(fallbackWidth);

  useEffectMeasure(ref, setWidth);

  return { ref, width };
}

// Small indirections to keep the component above readable while reusing the
// exact ResizeObserver pattern from NoelDecorations (defined locally to avoid
// cross-file coupling of internal hooks).

// Aliases kept so call sites read like the Noel decorations.
const useIdReact = useId;
const useUid = useId;

function useReactRef() {
  return useRef<SVGSVGElement | null>(null);
}
function useStateWidth(fallback: number) {
  return useState(fallback);
}
function useEffectMeasure(
  ref: React.RefObject<SVGSVGElement | null>,
  setWidth: (fn: (cur: number) => number) => void,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth((cur) => (Math.abs(cur - next) >= 4 ? next : cur));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, setWidth]);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Compact confetti ridge for buttons and small chips.
 */
export function TetButtonConfetti({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <TetConfettiDriftSvg
        insetClass="inset-x-2 w-[calc(100%-16px)]"
        svgHeight={7}
        opacity={0.92}
        compact
      />
    );
  }
  return (
    <TetConfettiDriftSvg insetClass="inset-x-3 w-[calc(100%-24px)]" svgHeight={8} opacity={0.95} />
  );
}

/**
 * Confetti ridge for cards, modals, composers, floating widgets.
 */
export function TetCardConfetti({
  insetClass = "inset-x-4 w-[calc(100%-32px)]",
  svgHeight = 9,
  opacity = 0.9,
  seedKey,
}: {
  insetClass?: string;
  svgHeight?: number;
  opacity?: number;
  seedKey?: string | undefined;
}) {
  return (
    <TetConfettiDriftSvg
      insetClass={insetClass}
      svgHeight={svgHeight}
      opacity={opacity}
      seedKey={seedKey}
    />
  );
}

/**
 * Minimal geometric plum-blossom mark — the Tet companion to NoelSnowflakeMark, drawn in the
 * same 1.5px-stroke Lucide craft style.
 */
export function TetBlossomMark({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <path
          key={a}
          d="M8 8 C8 5.6, 9.6 4.2, 8 1.8 C6.4 4.2, 8 5.6, 8 8 Z"
          transform={`rotate(${a} 8 8)`}
        />
      ))}
    </svg>
  );
}

/**
 * Whisper-soft background petal rain for the dark chat stream canvas.
 */
const CHAT_TET_PETALS: readonly TetPetalSpec[] = [
  {
    id: "ct-1",
    left: "12%",
    size: 2.6,
    opacity: 0.13,
    duration: 24,
    delay: -4,
    drift: 9,
    tint: "#FFC94D",
  },
  {
    id: "ct-2",
    left: "31%",
    size: 3,
    opacity: 0.15,
    duration: 21,
    delay: -12,
    drift: -8,
    tint: "#FFB3C1",
  },
  {
    id: "ct-3",
    left: "52%",
    size: 2.4,
    opacity: 0.12,
    duration: 25,
    delay: -7,
    drift: 8,
    tint: "#FFC94D",
  },
  {
    id: "ct-4",
    left: "71%",
    size: 3.1,
    opacity: 0.15,
    duration: 20,
    delay: -16,
    drift: -9,
    tint: "#FFB3C1",
  },
  {
    id: "ct-5",
    left: "89%",
    size: 2.5,
    opacity: 0.13,
    duration: 23,
    delay: -9,
    drift: 8,
    tint: "#FFC94D",
  },
];

export function TetAmbientPetals() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [contain:strict]"
    >
      {CHAT_TET_PETALS.map((p) => {
        const style: CSSProperties = {
          left: p.left,
          top: "-10px",
          width: `${p.size}px`,
          height: `${p.size * 0.72}px`,
          opacity: p.opacity,
          animationDuration: `${p.duration}s`,
          animationDelay: `${p.delay}s`,
          backgroundColor: p.tint,
          ["--snow-drift" as string]: `${p.drift}px`,
        };
        return <span key={p.id} style={style} className="kf-tet-petal absolute rounded-[50%]" />;
      })}
    </div>
  );
}

/**
 * Warm gold-glow corner sheen tucked strictly into the 4 corners of the Desktop Widget,
 * leaving the central 85% photo completely crisp and unobstructed.
 */
export function TetWidgetCornerGlow() {
  const uid = useId();
  const tlId = `kf-tt-tl-${uid}`;
  const trId = `kf-tt-tr-${uid}`;
  const blId = `kf-tt-bl-${uid}`;
  const brId = `kf-tt-br-${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 320"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-[16] h-full w-full rounded-[inherit]"
    >
      <defs>
        <radialGradient id={tlId} cx="4%" cy="4%" r="22%">
          <stop offset="0%" stopColor="#FFD97A" stopOpacity="0.26" />
          <stop offset="55%" stopColor="#FFC94D" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#FFC94D" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={trId} cx="96%" cy="4%" r="24%">
          <stop offset="0%" stopColor="#FFD97A" stopOpacity="0.3" />
          <stop offset="55%" stopColor="#FFC94D" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FFC94D" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={blId} cx="4%" cy="96%" r="22%">
          <stop offset="0%" stopColor="#FFD97A" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#FFC94D" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#FFC94D" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={brId} cx="96%" cy="96%" r="20%">
          <stop offset="0%" stopColor="#FFD97A" stopOpacity="0.2" />
          <stop offset="55%" stopColor="#FFC94D" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#FFC94D" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="320" height="320" fill={`url(#${tlId})`} />
      <rect width="320" height="320" fill={`url(#${trId})`} />
      <rect width="320" height="320" fill={`url(#${blId})`} />
      <rect width="320" height="320" fill={`url(#${brId})`} />
      {/* Scattered gold confetti specks in corners */}
      <g fill="#FFC94D" opacity="0.5">
        <circle cx="298" cy="18" r="1.1" />
        <circle cx="305" cy="28" r="0.8" />
        <circle cx="288" cy="24" r="0.7" />
        <circle cx="22" cy="18" r="0.9" />
        <circle cx="15" cy="27" r="0.7" />
        <circle cx="18" cy="300" r="0.95" />
        <circle cx="28" cy="306" r="0.7" />
        <circle cx="301" cy="301" r="0.8" />
      </g>
      <g fill="#FFB3C1" opacity="0.4">
        <ellipse cx="292" cy="34" rx="1.3" ry="0.8" transform="rotate(28 292 34)" />
        <ellipse cx="26" cy="34" rx="1.2" ry="0.75" transform="rotate(-18 26 34)" />
        <ellipse cx="34" cy="296" rx="1.25" ry="0.8" transform="rotate(36 34 296)" />
      </g>
    </svg>
  );
}

/**
 * Razor-thin warm lantern-light garland tucked inside the top dark vignette of the Widget.
 */
const WIDGET_TET_BULBS = [
  { id: "wt1", x: 38, y: 12, color: "#E8434A" },
  { id: "wt2", x: 96, y: 16, color: "#FFC94D" },
  { id: "wt3", x: 160, y: 14, color: "#E8434A" },
  { id: "wt4", x: 224, y: 16, color: "#FFC94D" },
  { id: "wt5", x: 282, y: 12, color: "#E8434A" },
] as const;

export function TetWidgetLights() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 24"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 z-[15] h-6 w-full opacity-90"
    >
      <path
        d="M8,3 Q84,18 160,10 T312,3"
        fill="none"
        stroke="rgba(255,201,77,0.18)"
        strokeWidth="0.9"
      />
      {WIDGET_TET_BULBS.map((b) => (
        <g key={b.id}>
          <circle cx={b.x} cy={b.y} r="6.5" fill={b.color} opacity="0.22" />
          <ellipse cx={b.x} cy={b.y} rx="2" ry="2.6" fill={b.color} opacity="0.94" />
          <circle cx={b.x - 0.5} cy={b.y - 0.8} r="0.6" fill="#FFD97A" opacity="0.9" />
        </g>
      ))}
    </svg>
  );
}

/**
 * Curated 1-click Tet gradient swatches for Studio custom captions when the Tet theme is active.
 */
export const TET_STUDIO_GRADIENTS = [
  { id: "lacquer", label: "Đỏ Sơn Xuân", icon: "🏮", colors: ["#8E1F26", "#3D0D10"] as const },
  { id: "apricot", label: "Vàng Mai", icon: "🌼", colors: ["#C98F1E", "#5C3E0E"] as const },
  { id: "jade", label: "Xanh Ngọc Xuân", icon: "🍀", colors: ["#2E7D5F", "#0F2E22"] as const },
] as const;
