import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react";

interface SnowFlakeSpec {
  id: string;
  left: string;
  size: number;
  opacity: number;
  duration: number;
  delay: number;
  drift: number;
}

/** Lightweight two-layer parallax snowfall (zero CSS blur/shadow filters for minimal GPU cost). */
const SIDEBAR_FLAKES: readonly SnowFlakeSpec[] = [
  { id: "sf-d1", left: "10%", size: 1.6, opacity: 0.15, duration: 24, delay: -3, drift: 6 },
  { id: "sf-d2", left: "32%", size: 1.8, opacity: 0.16, duration: 22, delay: -9, drift: -7 },
  { id: "sf-d3", left: "58%", size: 1.7, opacity: 0.15, duration: 25, delay: -15, drift: 6 },
  { id: "sf-d4", left: "84%", size: 1.8, opacity: 0.16, duration: 23, delay: -6, drift: -6 },
  { id: "sf-n1", left: "20%", size: 2.5, opacity: 0.28, duration: 15, delay: -2, drift: 9 },
  { id: "sf-n2", left: "46%", size: 2.7, opacity: 0.3, duration: 16, delay: -11, drift: -9 },
  { id: "sf-n3", left: "70%", size: 2.4, opacity: 0.26, duration: 14.5, delay: -7, drift: 8 },
  { id: "sf-n4", left: "91%", size: 2.2, opacity: 0.24, duration: 17, delay: -13, drift: -7 },
];

const HEADER_FLAKES: readonly SnowFlakeSpec[] = [
  { id: "hf-1", left: "15%", size: 2, opacity: 0.22, duration: 9, delay: -1.5, drift: 8 },
  { id: "hf-2", left: "42%", size: 2.3, opacity: 0.24, duration: 10, delay: -4.5, drift: 9 },
  { id: "hf-3", left: "69%", size: 1.9, opacity: 0.2, duration: 9.5, delay: -6.2, drift: 7 },
  { id: "hf-4", left: "89%", size: 2.2, opacity: 0.23, duration: 10.5, delay: -3.2, drift: 8 },
];

const FULL_BULBS = [
  { id: "b1", x: 18, y: 11, color: "#f5b942" },
  { id: "b2", x: 58, y: 15, color: "#ffe7b3" },
  { id: "b3", x: 98, y: 13, color: "#d45c5c" },
  { id: "b4", x: 140, y: 16, color: "#f5b942" },
  { id: "b5", x: 182, y: 13, color: "#ffe7b3" },
  { id: "b6", x: 222, y: 10, color: "#d45c5c" },
] as const;

const COMPACT_BULBS = [
  { id: "cb1", x: 14, y: 10, color: "#f5b942" },
  { id: "cb2", x: 37, y: 14, color: "#ffe7b3" },
  { id: "cb3", x: 60, y: 10, color: "#d45c5c" },
] as const;

/**
 * Gentle two-layer parallax snowfall strictly inside the Sidebar rail (zero clutter over photos).
 */
export function NoelSidebarSnow() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [contain:strict]"
    >
      {SIDEBAR_FLAKES.map((flake) => {
        const style: CSSProperties = {
          left: flake.left,
          top: "-10px",
          width: `${flake.size}px`,
          height: `${flake.size}px`,
          opacity: flake.opacity,
          animationDuration: `${flake.duration}s`,
          animationDelay: `${flake.delay}s`,
          ["--snow-drift" as string]: `${flake.drift}px`,
        };
        return (
          <span
            key={flake.id}
            style={style}
            className="kf-snowflake absolute rounded-full bg-[#eef5ff]"
          />
        );
      })}
    </div>
  );
}

/**
 * Whisper-soft snowflakes drifting across only the top utility strip.
 */
export function NoelHeaderSnow() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [contain:strict]"
    >
      {HEADER_FLAKES.map((flake) => {
        const style: CSSProperties = {
          left: flake.left,
          top: "-4px",
          width: `${flake.size}px`,
          height: `${flake.size}px`,
          opacity: flake.opacity,
          animationDuration: `${flake.duration}s`,
          animationDelay: `${flake.delay}s`,
        };
        return (
          <span
            key={flake.id}
            style={style}
            className="kf-snowflake-top absolute rounded-full bg-[#eef5ff]"
          />
        );
      })}
    </div>
  );
}

/**
 * Delicate warm candlelight string lights hugging the top edge of the Sidebar (static warm bokeh,
 * zero per-frame SVG rasterization).
 */
export function NoelStringLights({ collapsed = false }: { collapsed?: boolean }) {
  const bulbs = collapsed ? COMPACT_BULBS : FULL_BULBS;
  const viewBox = collapsed ? "0 0 74 20" : "0 0 240 22";
  const wirePath = collapsed ? "M0,3 Q37,15 74,3" : "M0,3 Q38,15 78,9 T158,11 T240,3";

  return (
    <svg
      aria-hidden="true"
      viewBox={viewBox}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-5 w-full"
    >
      <path d={wirePath} fill="none" stroke="rgba(246,242,233,0.14)" strokeWidth="1" />
      {bulbs.map((b) => (
        <g key={b.id}>
          <rect x={b.x - 1.3} y={b.y - 5} width="2.6" height="2.2" rx="0.7" fill="#263630" />
          <circle cx={b.x} cy={b.y} r="5.6" fill={b.color} opacity="0.2" />
          <ellipse cx={b.x} cy={b.y} rx="2.1" ry="2.8" fill={b.color} opacity="0.92" />
          <circle cx={b.x - 0.6} cy={b.y - 0.9} r="0.65" fill="#fffaf0" opacity="0.85" />
        </g>
      ))}
    </svg>
  );
}

/**
 * High-craft shaded velvet Santa hat designed to hug a rounded squircle logo corner smoothly
 * (curved plush fur trim, graceful draped velvet S-curve with light/shadow gradient, radial pom-pom).
 */
export function NoelSantaHat({ className = "h-6 w-7" }: { className?: string }) {
  const uid = useId();
  const velvetId = `kf-hat-velvet-${uid}`;
  const foldId = `kf-hat-fold-${uid}`;
  const furId = `kf-hat-fur-${uid}`;
  const pomId = `kf-hat-pom-${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 52"
      fill="none"
      className={`pointer-events-none drop-shadow-[0_3px_5px_rgba(0,0,0,0.5)] ${className}`}
    >
      <defs>
        <linearGradient id={velvetId} x1="12" y1="6" x2="48" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EF4E4E" />
          <stop offset="55%" stopColor="#C92E32" />
          <stop offset="100%" stopColor="#8E1920" />
        </linearGradient>
        <linearGradient id={foldId} x1="34" y1="14" x2="54" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C141A" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#B8242A" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id={furId} x1="6" y1="26" x2="46" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="65%" stopColor="#F2F0EC" />
          <stop offset="100%" stopColor="#D7DCE4" />
        </linearGradient>
        <radialGradient id={pomId} cx="38%" cy="34%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="65%" stopColor="#EFF3F8" />
          <stop offset="100%" stopColor="#CBD4E1" />
        </radialGradient>
      </defs>

      {/* Main draped velvet crown */}
      <path
        d="M9 32 C11 16, 23 5, 38 7 C48 8.4, 54 16.5, 55.5 26 C50.5 21.5, 45.5 20.5, 41 23 C42.5 28, 43.5 32.5, 44 37 Z"
        fill={`url(#${velvetId})`}
      />

      {/* Soft velvet specular highlight along left ridge */}
      <path
        d="M15 26 C18 15, 26 9.5, 36.5 9.5 C31 11.5, 23.5 17.5, 20.5 27.5 Z"
        fill="#FF9494"
        opacity="0.28"
      />

      {/* Shaded crease under drooping tail */}
      <path
        d="M36 23 C41 19.5, 47.5 19.5, 54.5 25.2 C49.5 22.8, 44.5 22.5, 41 24.5 C42 29, 43 32.5, 43.5 36.5 L35.5 33.5 C36 29.5, 36 26, 36 23 Z"
        fill={`url(#${foldId})`}
      />

      {/* Curved plush fur brim hugging the rounded logo corner */}
      <path
        d="M5 32.2 C10.5 28.8, 17 28, 24.5 29 C32.5 30, 39.5 32.6, 45.2 36.4 C47.8 38.1, 47.2 42.3, 44.2 43.2 C38.5 40.1, 31.8 37.6, 24 36.6 C16.8 35.7, 11 36.6, 7 39.1 C3.9 40.3, 2.5 33.9, 5 32.2 Z"
        fill={`url(#${furId})`}
      />
      {/* Subtle brim shadow crease */}
      <path
        d="M7.5 37.6 C17.5 34, 32 35.6, 43.8 41.8"
        stroke="rgba(148,163,184,0.34)"
        strokeWidth="1.15"
        strokeLinecap="round"
      />

      {/* Fluffy shaded pom-pom */}
      <circle cx="55.5" cy="27.2" r="6.3" fill={`url(#${pomId})`} />
    </svg>
  );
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

interface DriftKnot {
  x: number;
  y: number;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline -> SVG cubic Bézier segments.
 * Overshoot-free (never dips below baseline) and strictly zero-slope at both endpoints
 * so the snowbank feathers tangentially into the card's top border.
 */
function buildMonotoneCubicPath(knots: readonly DriftKnot[], moveToStart: boolean): string {
  const n = knots.length;
  if (n < 2) return "";
  const first = knots[0];
  const last = knots[n - 1];
  if (!first || !last) return "";

  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = knots[i];
    const p1 = knots[i + 1];
    if (!p0 || !p1) continue;
    const d = Math.max(0.001, p1.x - p0.x);
    dx.push(d);
    slopes.push((p1.y - p0.y) / d);
  }

  const m: number[] = new Array(n).fill(0);
  // Zero tangent at both outer endpoints for seamless horizontal landing
  m[0] = 0;
  m[n - 1] = 0;
  for (let i = 1; i < n - 1; i += 1) {
    const s0 = slopes[i - 1] ?? 0;
    const s1 = slopes[i] ?? 0;
    m[i] = s0 * s1 > 0 ? (s0 + s1) * 0.5 : 0;
  }

  // Enforce monotonicity so curves never overshoot below baseline or spike awkwardly
  for (let i = 0; i < n - 1; i += 1) {
    const dk = slopes[i] ?? 0;
    if (Math.abs(dk) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = (m[i] ?? 0) / dk;
      const b = (m[i + 1] ?? 0) / dk;
      const s2 = a * a + b * b;
      if (s2 > 9) {
        const t = 3 / Math.sqrt(s2);
        m[i] = t * a * dk;
        m[i + 1] = t * b * dk;
      }
    }
  }

  let d = moveToStart ? `M${first.x.toFixed(2)},${first.y.toFixed(2)}` : "";
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = knots[i];
    const p1 = knots[i + 1];
    const seg = dx[i] ?? 0;
    if (!p0 || !p1) continue;
    const step = seg / 3;
    const c1x = p0.x + step;
    const c1y = p0.y + (m[i] ?? 0) * step;
    const c2x = p1.x - step;
    const c2y = p1.y - (m[i + 1] ?? 0) * step;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p1.x.toFixed(2)},${p1.y.toFixed(2)}`;
  }
  return d;
}

interface OrganicDriftLayer {
  fillPath: string;
  crestPath: string;
  leftX: number;
  rightX: number;
  fadeInFrac: number;
  fadeOutFrac: number;
}

function buildOrganicDriftLayer(
  width: number,
  baseY: number,
  maxHeight: number,
  seed: number,
  options: { compact?: boolean; insetMin?: number; insetMax?: number; skirtPx?: number } = {},
): OrganicDriftLayer {
  const rand = createMulberry32(seed);
  const w = Math.max(28, Math.round(width));
  const compact = options.compact ?? false;
  const maxInset = Math.min(options.insetMax ?? (compact ? 2 : 10), w * 0.08);
  const minInset = Math.min(options.insetMin ?? 0, maxInset);
  const leftX = minInset + rand() * (maxInset - minInset);
  const rightX = w - (minInset + rand() * (maxInset - minInset));
  const span = Math.max(20, rightX - leftX);

  // Asymmetric natural end tapers so snowbanks slope softly down to zero on each side
  const taperLeft = Math.min(
    span * 0.34,
    Math.max(compact ? 10 : 22, (compact ? 14 : 34) + rand() * (compact ? 6 : 22)),
  );
  const taperRight = Math.min(
    span * 0.34,
    Math.max(compact ? 10 : 22, (compact ? 14 : 34) + rand() * (compact ? 6 : 22)),
  );

  // Low-frequency wind envelope adds broad organic asymmetry across the whole card
  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const freqA = 1.4 + rand() * 1.4;
  const freqB = 2.9 + rand() * 2.2;

  const xs: number[] = [leftX];
  // Intermediate gentle ramp-in knot for ultra-smooth S-curve entry
  xs.push(leftX + taperLeft * (0.42 + rand() * 0.16));

  let cursor = leftX + taperLeft;
  const endZone = rightX - taperRight;
  const stepMin = compact ? 9 : 20;
  const stepRange = compact ? 10 : 30;
  while (cursor < endZone - (compact ? 6 : 12)) {
    xs.push(cursor);
    cursor += stepMin + rand() * stepRange;
  }

  // Intermediate gentle ramp-out knot for ultra-smooth S-curve exit (strictly increasing xs)
  const tailStart = Math.max(xs[xs.length - 1] ?? leftX, endZone);
  if (tailStart > (xs[xs.length - 1] ?? leftX) + 3 && tailStart < rightX - 6) {
    xs.push(tailStart);
  }
  const rampOut = rightX - taperRight * (0.42 + rand() * 0.16);
  if (rampOut > (xs[xs.length - 1] ?? leftX) + 3 && rampOut < rightX - 3) {
    xs.push(rampOut);
  }
  xs.push(rightX);

  const skirtMax = options.skirtPx ?? 0.55;
  const topKnots: DriftKnot[] = [];
  const botKnots: DriftKnot[] = [];

  for (let i = 0; i < xs.length; i += 1) {
    const x = xs[i] ?? leftX;
    if (i === 0 || i === xs.length - 1) {
      topKnots.push({ x, y: baseY });
      botKnots.push({ x, y: baseY });
      continue;
    }

    const u = (x - leftX) / span;
    // Raised-cosine end envelope guarantees smooth tangent transition to height 0
    const envL =
      x < leftX + taperLeft
        ? 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, (x - leftX) / taperLeft))
        : 1;
    const envR =
      x > rightX - taperRight
        ? 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, (rightX - x) / taperRight))
        : 1;
    const env = Math.min(envL, envR);

    const wind =
      0.56 +
      0.24 * Math.sin(u * Math.PI * freqA + phaseA) +
      0.2 * Math.cos(u * Math.PI * freqB + phaseB);

    const roll = rand();
    let localFactor: number;
    if (roll < 0.2) {
      // Occasional flat wind-swept saddle (thin resting snow dusting)
      localFactor = 0.14 + rand() * 0.22;
    } else if (roll > 0.72) {
      // Occasional fuller pillowy drift mound
      localFactor = 0.78 + rand() * 0.26;
    } else {
      localFactor = 0.36 + rand() * 0.4;
    }

    const h = Math.min(
      maxHeight,
      Math.max(0.25, maxHeight * Math.min(1, wind) * localFactor) * env,
    );
    topKnots.push({ x, y: baseY - h });
    // Tiny border-sealing thickness proportional to local snow height (strictly 0 at ends)
    botKnots.push({ x, y: baseY + Math.min(skirtMax, h * 0.18) });
  }

  const crestPath = buildMonotoneCubicPath(topKnots, true);
  const bottomReversed = [...botKnots].reverse();
  const returnPath = buildMonotoneCubicPath(bottomReversed, false);
  const fillPath = `${crestPath}${returnPath} Z`;

  return {
    fillPath,
    crestPath,
    leftX,
    rightX,
    fadeInFrac: Math.min(0.32, (taperLeft * 0.92) / span),
    fadeOutFrac: Math.min(0.32, (taperRight * 0.92) / span),
  };
}

function useMeasuredWidth(fallbackWidth: number) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(fallbackWidth);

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
  }, []);

  return { ref, width };
}

interface ProceduralSnowDriftProps {
  insetClass: string;
  maxHeight: number;
  baseY: number;
  svgHeight: number;
  opacity?: number;
  compact?: boolean;
  seedKey?: string | undefined;
}

function ProceduralSnowDriftSvg({
  insetClass,
  maxHeight,
  baseY,
  svgHeight,
  opacity = 0.94,
  compact = false,
  seedKey,
}: ProceduralSnowDriftProps) {
  const uid = useId();
  const { ref, width } = useMeasuredWidth(compact ? 48 : 320);

  const layers = useMemo(() => {
    const baseSeed = hashSeed(seedKey ?? uid);
    const front = buildOrganicDriftLayer(width, baseY, maxHeight, baseSeed, {
      compact,
      insetMin: 0,
      insetMax: compact ? 2 : 10,
      skirtPx: 0.45,
    });
    const back = compact
      ? null
      : buildOrganicDriftLayer(width, baseY, maxHeight * 0.82, (baseSeed ^ 0x9e3779b9) >>> 0, {
          compact: false,
          insetMin: 4,
          insetMax: 24,
          skirtPx: 0.25,
        });
    return { front, back };
  }, [uid, seedKey, width, baseY, maxHeight, compact]);

  const frontFillId = `kf-drift-fill-${uid}`;
  const backFillId = `kf-drift-back-${uid}`;
  const crestStrokeId = `kf-drift-crest-${uid}`;
  const gradTop = Math.max(0, baseY - maxHeight);

  return (
    <svg
      ref={ref}
      aria-hidden="true"
      viewBox={`0 0 ${Math.max(28, width)} ${svgHeight}`}
      style={{
        top: `${-baseY}px`,
        height: `${svgHeight}px`,
        opacity,
      }}
      className={`pointer-events-none absolute z-20 overflow-visible ${insetClass}`}
    >
      <defs>
        <linearGradient
          id={frontFillId}
          x1="0"
          y1={gradTop}
          x2="0"
          y2={baseY + 0.5}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.97" />
          <stop offset="52%" stopColor="#E4EEF9" stopOpacity="0.9" />
          <stop offset="88%" stopColor="#C8DCEF" stopOpacity="0.68" />
          <stop offset="100%" stopColor="#B8D0EA" stopOpacity="0.16" />
        </linearGradient>
        {layers.back ? (
          <linearGradient
            id={backFillId}
            x1="0"
            y1={gradTop}
            x2="0"
            y2={baseY + 0.4}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#DCE8F6" stopOpacity="0.52" />
            <stop offset="75%" stopColor="#B8CFE8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#A9C5E2" stopOpacity="0" />
          </linearGradient>
        ) : null}
        <linearGradient
          id={crestStrokeId}
          x1={layers.front.leftX}
          y1="0"
          x2={layers.front.rightX}
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop
            offset={`${(layers.front.fadeInFrac * 100).toFixed(1)}%`}
            stopColor="#FFFFFF"
            stopOpacity="0.92"
          />
          <stop offset="50%" stopColor="#F8FBFF" stopOpacity="0.96" />
          <stop
            offset={`${((1 - layers.front.fadeOutFrac) * 100).toFixed(1)}%`}
            stopColor="#FFFFFF"
            stopOpacity="0.92"
          />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {layers.back ? <path d={layers.back.fillPath} fill={`url(#${backFillId})`} /> : null}
      <path d={layers.front.fillPath} fill={`url(#${frontFillId})`} />
      <path
        d={layers.front.crestPath}
        fill="none"
        stroke={`url(#${crestStrokeId})`}
        strokeWidth="0.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Stitch-inspired organic, non-repeating snowdrift resting flush along the top edge of a button.
 */
export function NoelButtonSnowDrift({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <ProceduralSnowDriftSvg
        insetClass="inset-x-2 w-[calc(100%-16px)]"
        maxHeight={4.2}
        baseY={6}
        svgHeight={7}
        opacity={0.94}
        compact
      />
    );
  }

  return (
    <ProceduralSnowDriftSvg
      insetClass="inset-x-3 w-[calc(100%-24px)]"
      maxHeight={5.2}
      baseY={7}
      svgHeight={8}
      opacity={0.95}
    />
  );
}

/**
 * Aspect-ratio-immune crystalline corner frost (fixed 1:1 corner SVGs so mist and micro-crystals
 * never stretch into ovals or horizontal streaks on wide headers/cards).
 */
export function NoelCornerFrost({
  compact = false,
  corners = "diagonal",
}: {
  compact?: boolean;
  corners?: "diagonal" | "top-right";
}) {
  const uid = useId();
  const trId = `kf-frost-tr-${uid}`;
  const blId = `kf-frost-bl-${uid}`;
  const trSize = compact ? "h-12 w-12" : "h-24 w-24";
  const blSize = compact ? "h-10 w-10" : "h-20 w-20";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
    >
      {/* Top-Right 1:1 Crystalline Frost Wisp */}
      <svg
        aria-hidden="true"
        viewBox="0 0 96 96"
        className={`absolute right-0 top-0 ${trSize}`}
        fill="none"
      >
        <defs>
          <radialGradient id={trId} cx="94%" cy="6%" r="86%">
            <stop offset="0%" stopColor="#EBF5FF" stopOpacity="0.28" />
            <stop offset="45%" stopColor="#CCE2FA" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#CCE2FA" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="96" height="96" fill={`url(#${trId})`} />
        {/* Delicate ice crystal needles */}
        <g stroke="#EBF5FF" strokeLinecap="round" opacity="0.22" strokeWidth="0.65">
          <path d="M95 2 L76 14 M86 8 L82 3 M84 9 L78 10" />
          <path d="M95 5 L82 26 M89 15 L93 17 M86 19 L82 20" />
          <path d="M92 2 L68 7 M81 4.5 L77 1.5" />
        </g>
        {/* Crisp unstretched micro-dust */}
        <g fill="#F4F9FF">
          <circle cx="84" cy="11" r="0.85" opacity="0.52" />
          <circle cx="90" cy="18" r="0.7" opacity="0.45" />
          <circle cx="77" cy="16" r="0.6" opacity="0.36" />
          <circle cx="88" cy="6" r="0.65" opacity="0.48" />
          <circle cx="71" cy="9" r="0.55" opacity="0.3" />
          <circle cx="83" cy="24" r="0.5" opacity="0.28" />
        </g>
      </svg>

      {/* Bottom-Left 1:1 Crystalline Frost Wisp */}
      {corners === "diagonal" ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 96 96"
          className={`absolute bottom-0 left-0 ${blSize}`}
          fill="none"
        >
          <defs>
            <radialGradient id={blId} cx="6%" cy="94%" r="82%">
              <stop offset="0%" stopColor="#EBF5FF" stopOpacity="0.22" />
              <stop offset="48%" stopColor="#CCE2FA" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#CCE2FA" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="96" height="96" fill={`url(#${blId})`} />
          <g stroke="#EBF5FF" strokeLinecap="round" opacity="0.18" strokeWidth="0.6">
            <path d="M2 94 L19 82 M10 88 L14 93 M12 87 L17 86" />
            <path d="M3 92 L13 73 M8 82 L5 79" />
          </g>
          <g fill="#F4F9FF">
            <circle cx="11" cy="84" r="0.8" opacity="0.45" />
            <circle cx="18" cy="88" r="0.6" opacity="0.36" />
            <circle cx="7" cy="77" r="0.55" opacity="0.34" />
            <circle cx="24" cy="91" r="0.5" opacity="0.26" />
          </g>
        </svg>
      ) : null}
    </div>
  );
}

/**
 * Stitch-inspired organic, non-repeating procedural snowbank resting cleanly along the top edge
 * of any card, modal, composer, or floating widget. Measures real container width via
 * ResizeObserver so mounds never repeat or stretch, and tapers with zero slope right into the
 * card border at both ends (zero harsh cut-off or mask smear).
 */
export function NoelCardSnowDrift({
  insetClass = "inset-x-4 w-[calc(100%-32px)]",
  maxHeight = 5.4,
  opacity = 0.92,
  seedKey,
}: {
  insetClass?: string;
  maxHeight?: number;
  opacity?: number;
  seedKey?: string | undefined;
}) {
  return (
    <ProceduralSnowDriftSvg
      insetClass={insetClass}
      maxHeight={maxHeight}
      baseY={8}
      svgHeight={9}
      opacity={opacity}
      seedKey={seedKey}
    />
  );
}

/**
 * Minimal geometric 6-point snowflake mark matching Lucide 1.5px stroke craft.
 */
export function NoelSnowflakeMark({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M8 1.5v13M2.37 4.75l11.26 6.5M13.63 4.75l-11.26 6.5" />
      <path d="M6.3 3.1 8 4.6l1.7-1.5M6.3 12.9 8 11.4l1.7 1.5M3.2 7.1l1.9-.3.6-1.8M12.8 8.9l-1.9.3-.6 1.8M12.8 7.1l-1.9-.3-.6-1.8M3.2 8.9l1.9.3.6 1.8" />
    </svg>
  );
}

const CHAT_AMBIENT_FLAKES: readonly SnowFlakeSpec[] = [
  { id: "cf-1", left: "12%", size: 2, opacity: 0.13, duration: 24, delay: -4, drift: 9 },
  { id: "cf-2", left: "31%", size: 2.3, opacity: 0.15, duration: 21, delay: -12, drift: -8 },
  { id: "cf-3", left: "52%", size: 1.9, opacity: 0.12, duration: 25, delay: -7, drift: 8 },
  { id: "cf-4", left: "71%", size: 2.4, opacity: 0.15, duration: 20, delay: -16, drift: -9 },
  { id: "cf-5", left: "89%", size: 2, opacity: 0.13, duration: 23, delay: -9, drift: 8 },
];

/**
 * Whisper-soft background snow specifically for dark chat stream canvas (zero blur/shadow GPU cost).
 */
export function NoelAmbientSnow() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [contain:strict]"
    >
      {CHAT_AMBIENT_FLAKES.map((flake) => {
        const style: CSSProperties = {
          left: flake.left,
          top: "-10px",
          width: `${flake.size}px`,
          height: `${flake.size}px`,
          opacity: flake.opacity,
          animationDuration: `${flake.duration}s`,
          animationDelay: `${flake.delay}s`,
          ["--snow-drift" as string]: `${flake.drift}px`,
        };
        return (
          <span
            key={flake.id}
            style={style}
            className="kf-snowflake absolute rounded-full bg-[#e8f3ff]"
          />
        );
      })}
    </div>
  );
}

/**
 * Crystalline frosted-glass corner sheen tucked strictly into the 4 corners of Desktop Widget 2.0,
 * leaving the central 85% photo completely crisp and unobstructed.
 */
export function NoelWidgetFrostCorners() {
  const uid = useId();
  const tlId = `kf-w-tl-${uid}`;
  const trId = `kf-w-tr-${uid}`;
  const blId = `kf-w-bl-${uid}`;
  const brId = `kf-w-br-${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 320"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-[16] h-full w-full rounded-[inherit]"
    >
      <defs>
        <radialGradient id={tlId} cx="4%" cy="4%" r="22%">
          <stop offset="0%" stopColor="#EDF6FF" stopOpacity="0.3" />
          <stop offset="55%" stopColor="#CBE1F8" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#CBE1F8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={trId} cx="96%" cy="4%" r="24%">
          <stop offset="0%" stopColor="#EDF6FF" stopOpacity="0.34" />
          <stop offset="55%" stopColor="#CBE1F8" stopOpacity="0.09" />
          <stop offset="100%" stopColor="#CBE1F8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={blId} cx="4%" cy="96%" r="22%">
          <stop offset="0%" stopColor="#EDF6FF" stopOpacity="0.24" />
          <stop offset="55%" stopColor="#CBE1F8" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#CBE1F8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={brId} cx="96%" cy="96%" r="20%">
          <stop offset="0%" stopColor="#EDF6FF" stopOpacity="0.2" />
          <stop offset="55%" stopColor="#CBE1F8" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#CBE1F8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="320" height="320" fill={`url(#${tlId})`} />
      <rect width="320" height="320" fill={`url(#${trId})`} />
      <rect width="320" height="320" fill={`url(#${blId})`} />
      <rect width="320" height="320" fill={`url(#${brId})`} />
      <g fill="#F4F9FF" opacity="0.52">
        <circle cx="298" cy="18" r="1.1" />
        <circle cx="305" cy="28" r="0.8" />
        <circle cx="288" cy="24" r="0.7" />
        <circle cx="22" cy="18" r="0.9" />
        <circle cx="15" cy="27" r="0.7" />
        <circle cx="18" cy="300" r="0.95" />
        <circle cx="28" cy="306" r="0.7" />
        <circle cx="301" cy="301" r="0.8" />
      </g>
    </svg>
  );
}

const WIDGET_BULBS = [
  { id: "wb1", x: 38, y: 11, color: "#f5b942" },
  { id: "wb2", x: 96, y: 15, color: "#fff1d0" },
  { id: "wb3", x: 160, y: 13, color: "#d45c5c" },
  { id: "wb4", x: 224, y: 15, color: "#f5b942" },
  { id: "wb5", x: 282, y: 11, color: "#fff1d0" },
] as const;

/**
 * Razor-thin warm candlelight fairy garland tucked inside the top dark vignette of the Widget
 * (static warm bokeh, zero per-frame SVG rasterization).
 */
export function NoelWidgetLights() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 24"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 z-[15] h-6 w-full opacity-85"
    >
      <path
        d="M8,3 Q84,18 160,10 T312,3"
        fill="none"
        stroke="rgba(246,242,233,0.16)"
        strokeWidth="0.9"
      />
      {WIDGET_BULBS.map((b) => (
        <g key={b.id}>
          <circle cx={b.x} cy={b.y} r="6.5" fill={b.color} opacity="0.22" />
          <ellipse cx={b.x} cy={b.y} rx="2" ry="2.6" fill={b.color} opacity="0.94" />
          <circle cx={b.x - 0.5} cy={b.y - 0.8} r="0.6" fill="#fffaf0" opacity="0.88" />
        </g>
      ))}
    </svg>
  );
}

/**
 * Curated 1-click holiday gradient swatches for Studio custom captions when Noel theme is active.
 */
export const NOEL_STUDIO_GRADIENTS = [
  { id: "pine", label: "Đêm Thông", icon: "🎄", colors: ["#133629", "#0a1c17"] as const },
  { id: "candle", label: "Ánh Nến Vàng", icon: "✨", colors: ["#b6731a", "#5c2e0e"] as const },
  { id: "holly", label: "Đỏ Giáng Sinh", icon: "❄️", colors: ["#9e242a", "#471117"] as const },
] as const;
