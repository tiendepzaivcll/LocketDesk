import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react";
import type * as React from "react";

/* ============================================================
 * Tết 2027 — Imperial Crimson Lacquer & Metallic Gold Set
 * Palette: crimson lantern #E63946 / metallic gold #FFD166 / amber #F59E0B / pale gold #FFF0A8
 * All animations are compositor-only (transform/opacity) and auto-pause via
 * html.kf-anim-paused (defined in global.css).
 * ============================================================ */

/**
 * Whisper-soft golden apricot-blossom petal & gold-dust rain inside the sidebar rail.
 * Two-layer parallax structure with metallic gold & warm amber hues.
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
    opacity: 0.13,
    duration: 26,
    delay: -4,
    drift: 7,
    tint: "#FFD166",
  },
  {
    id: "tp-d2",
    left: "36%",
    size: 2.4,
    opacity: 0.14,
    duration: 23,
    delay: -11,
    drift: -8,
    tint: "#FFE8A3",
  },
  {
    id: "tp-d3",
    left: "62%",
    size: 2.3,
    opacity: 0.13,
    duration: 27,
    delay: -17,
    drift: 7,
    tint: "#F59E0B",
  },
  {
    id: "tp-d4",
    left: "86%",
    size: 2.4,
    opacity: 0.14,
    duration: 24,
    delay: -7,
    drift: -7,
    tint: "#FFE8A3",
  },
  // Near layer (slightly larger, soft golden shimmer)
  {
    id: "tp-n1",
    left: "22%",
    size: 3.2,
    opacity: 0.24,
    duration: 15.5,
    delay: -2,
    drift: 10,
    tint: "#FFD166",
  },
  {
    id: "tp-n2",
    left: "48%",
    size: 3.4,
    opacity: 0.25,
    duration: 17,
    delay: -12,
    drift: -9,
    tint: "#FFE8A3",
  },
  {
    id: "tp-n3",
    left: "72%",
    size: 3.1,
    opacity: 0.22,
    duration: 14.5,
    delay: -8,
    drift: 8,
    tint: "#F59E0B",
  },
  {
    id: "tp-n4",
    left: "91%",
    size: 2.9,
    opacity: 0.21,
    duration: 18,
    delay: -14,
    drift: -7,
    tint: "#FFD166",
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
          ["--petal-drift" as string]: `${p.drift}px`,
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
    size: 2.5,
    opacity: 0.18,
    duration: 9.5,
    delay: -1.5,
    drift: 8,
    tint: "#FFD166",
  },
  {
    id: "ht-2",
    left: "44%",
    size: 2.7,
    opacity: 0.19,
    duration: 10.5,
    delay: -4.5,
    drift: 9,
    tint: "#FFE8A3",
  },
  {
    id: "ht-3",
    left: "70%",
    size: 2.3,
    opacity: 0.16,
    duration: 9.8,
    delay: -6.2,
    drift: 7,
    tint: "#F59E0B",
  },
  {
    id: "ht-4",
    left: "90%",
    size: 2.6,
    opacity: 0.18,
    duration: 11,
    delay: -3.2,
    drift: 8,
    tint: "#FFD166",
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

interface LanternSpec {
  id: string;
  x: number;
  cordY: number;
  bodyY: number;
  rx: number;
  ry: number;
}

const EXPANDED_LANTERNS: readonly LanternSpec[] = [
  { id: "ln-1", x: 26, cordY: 4, bodyY: 18.5, rx: 6.4, ry: 7.4 },
  { id: "ln-2", x: 64, cordY: 8.5, bodyY: 15.8, rx: 5.2, ry: 6.0 },
  { id: "ln-3", x: 174, cordY: 8.5, bodyY: 15.8, rx: 5.2, ry: 6.0 },
  { id: "ln-4", x: 214, cordY: 4, bodyY: 18.5, rx: 6.4, ry: 7.4 },
];

const COLLAPSED_LANTERNS: readonly LanternSpec[] = [
  { id: "lnc-1", x: 17, cordY: 4.5, bodyY: 15.5, rx: 5.0, ry: 5.8 },
  { id: "lnc-2", x: 57, cordY: 4.5, bodyY: 15.5, rx: 5.0, ry: 5.8 },
];

/**
 * Glowing vermilion-and-gold lantern garland hung across the top edge of the Sidebar rail.
 * Framed neatly at the left & right edges so it never covers the brand mark or collapse toggle.
 */
export function TetLanternLights({ collapsed = false }: { collapsed?: boolean }) {
  const uid = useId();
  const bodyId = `kf-tet-lantern-body-${uid}`;
  const auraId = `kf-tet-lantern-aura-${uid}`;
  const goldId = `kf-tet-lantern-gold-${uid}`;

  const lanterns = collapsed ? COLLAPSED_LANTERNS : EXPANDED_LANTERNS;
  const viewBox = collapsed ? "0 0 74 32" : "0 0 240 34";

  return (
    <svg
      aria-hidden="true"
      viewBox={viewBox}
      preserveAspectRatio="xMidYMin meet"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[34px] w-full"
    >
      <defs>
        <radialGradient id={auraId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFD166" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#E63946" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#E63946" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={bodyId} cx="46%" cy="38%" r="62%">
          <stop offset="0%" stopColor="#FFE699" />
          <stop offset="32%" stopColor="#FF5A4E" />
          <stop offset="76%" stopColor="#D61F2C" />
          <stop offset="100%" stopColor="#8A0E18" />
        </radialGradient>
        <linearGradient id={goldId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="50%" stopColor="#FFE8A3" />
          <stop offset="100%" stopColor="#D9941A" />
        </linearGradient>
      </defs>

      {/* Graceful golden hanging cords */}
      {collapsed ? (
        <path d="M0,2 Q37,11 74,2" fill="none" stroke="rgba(255,209,102,0.34)" strokeWidth="0.85" />
      ) : (
        <>
          <path
            d="M0,1.5 Q42,13 94,2"
            fill="none"
            stroke="rgba(255,209,102,0.36)"
            strokeWidth="0.85"
          />
          <path
            d="M146,2 Q198,13 240,1.5"
            fill="none"
            stroke="rgba(255,209,102,0.36)"
            strokeWidth="0.85"
          />
        </>
      )}

      {lanterns.map((ln) => {
        const topCapY = ln.bodyY - ln.ry - 1.1;
        const botCapY = ln.bodyY + ln.ry - 0.3;
        const capW = ln.rx * 0.92;
        const botCapW = ln.rx * 0.72;
        return (
          <g key={ln.id}>
            {/* Warm outer glow halo */}
            <circle cx={ln.x} cy={ln.bodyY} r={ln.ry * 2.15} fill={`url(#${auraId})`} />
            {/* Vertical gold suspension string */}
            <line
              x1={ln.x}
              y1={0}
              x2={ln.x}
              y2={topCapY}
              stroke="rgba(255,209,102,0.58)"
              strokeWidth="0.75"
            />
            {/* Top gold crown */}
            <rect
              x={ln.x - capW / 2}
              y={topCapY}
              width={capW}
              height="1.5"
              rx="0.55"
              fill={`url(#${goldId})`}
            />
            {/* Vermilion lantern body */}
            <ellipse
              cx={ln.x}
              cy={ln.bodyY}
              rx={ln.rx}
              ry={ln.ry}
              fill={`url(#${bodyId})`}
              stroke="rgba(255,214,112,0.48)"
              strokeWidth="0.45"
            />
            {/* Metallic gold vertical ribs */}
            <ellipse
              cx={ln.x}
              cy={ln.bodyY}
              rx={ln.rx * 0.56}
              ry={ln.ry}
              fill="none"
              stroke="rgba(255,222,138,0.42)"
              strokeWidth="0.45"
            />
            <line
              x1={ln.x}
              y1={ln.bodyY - ln.ry}
              x2={ln.x}
              y2={ln.bodyY + ln.ry}
              stroke="rgba(255,226,150,0.45)"
              strokeWidth="0.45"
            />
            {/* Inner warm candle core sheen */}
            <ellipse
              cx={ln.x - ln.rx * 0.22}
              cy={ln.bodyY - ln.ry * 0.16}
              rx={ln.rx * 0.24}
              ry={ln.ry * 0.36}
              fill="#FFF3BF"
              opacity="0.48"
            />
            {/* Bottom gold collar */}
            <rect
              x={ln.x - botCapW / 2}
              y={botCapY}
              width={botCapW}
              height="1.35"
              rx="0.5"
              fill={`url(#${goldId})`}
            />
            {/* Golden knot & 3-strand silk tassel */}
            <circle cx={ln.x} cy={botCapY + 2.0} r="0.8" fill="#FFD166" />
            <line
              x1={ln.x}
              y1={botCapY + 2.6}
              x2={ln.x}
              y2={botCapY + 6.6}
              stroke="#FFD166"
              strokeWidth="0.7"
              opacity="0.9"
            />
            <line
              x1={ln.x - 0.9}
              y1={botCapY + 2.7}
              x2={ln.x - 1.3}
              y2={botCapY + 5.9}
              stroke="#F59E0B"
              strokeWidth="0.5"
              opacity="0.78"
            />
            <line
              x1={ln.x + 0.9}
              y1={botCapY + 2.7}
              x2={ln.x + 1.3}
              y2={botCapY + 5.9}
              stroke="#F59E0B"
              strokeWidth="0.5"
              opacity="0.78"
            />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Shaded imperial-crimson & metallic-gold Bao Lì Xì (Lucky Red Envelope) badge for logo & avatar corners:
 * portrait red silk envelope with gold border, curved envelope flap, central gold coin clasp, and hoa mai motif.
 */
export function TetLuckyEnvelope({ className = "h-6 w-5" }: { className?: string }) {
  const uid = useId();
  const bodyId = `kf-tet-lixi-body-${uid}`;
  const flapId = `kf-tet-lixi-flap-${uid}`;
  const goldId = `kf-tet-lixi-gold-${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 44 54"
      fill="none"
      className={`pointer-events-none drop-shadow-[0_3px_6px_rgba(0,0,0,0.52)] ${className}`}
    >
      <defs>
        <linearGradient id={bodyId} x1="8" y1="4" x2="36" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF575C" />
          <stop offset="52%" stopColor="#D81D2A" />
          <stop offset="100%" stopColor="#8C0D16" />
        </linearGradient>
        <linearGradient id={flapId} x1="10" y1="4" x2="34" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7074" />
          <stop offset="65%" stopColor="#E42835" />
          <stop offset="100%" stopColor="#A9141F" />
        </linearGradient>
        <linearGradient id={goldId} x1="6" y1="4" x2="38" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF2B2" />
          <stop offset="50%" stopColor="#FFD166" />
          <stop offset="100%" stopColor="#C88818" />
        </linearGradient>
      </defs>

      {/* Main red envelope body */}
      <rect
        x="6"
        y="4"
        width="32"
        height="46"
        rx="6"
        fill={`url(#${bodyId})`}
        stroke={`url(#${goldId})`}
        strokeWidth="1.9"
      />

      {/* Inner gold hairline frame */}
      <rect
        x="9.2"
        y="7.2"
        width="25.6"
        height="39.6"
        rx="3.8"
        stroke="rgba(255,226,150,0.36)"
        strokeWidth="0.85"
      />

      {/* Top curved envelope flap */}
      <path
        d="M6.8 9.2 C6.8 6.3, 9.1 4.8, 12 4.8 H32 C34.9 4.8, 37.2 6.3, 37.2 9.2 V11.5 C32.2 20.2, 11.8 20.2, 6.8 11.5 Z"
        fill={`url(#${flapId})`}
      />
      <path
        d="M6.8 11.4 C12 20.2, 32 20.2, 37.2 11.4"
        stroke={`url(#${goldId})`}
        strokeWidth="1.65"
        strokeLinecap="round"
      />

      {/* Soft silk specular sheen */}
      <path d="M10.5 7.5 H25.5 C20.5 10.2, 14.8 12.2, 10.5 13.4 Z" fill="#FFE2E2" opacity="0.26" />

      {/* Central metallic gold coin seal at flap clasp */}
      <circle
        cx="22"
        cy="19.2"
        r="6.3"
        fill={`url(#${goldId})`}
        stroke="#8C0D16"
        strokeWidth="0.7"
      />
      <circle cx="22" cy="19.2" r="4.9" stroke="rgba(140,13,22,0.35)" strokeWidth="0.55" />
      <rect
        x="19.9"
        y="17.1"
        width="4.2"
        height="4.2"
        rx="0.75"
        fill="#A5141F"
        stroke="#FFF2B2"
        strokeWidth="0.65"
      />

      {/* Lower golden apricot blossom (Hoa Mai) emblem */}
      <g transform="translate(22 35.5)">
        {[0, 72, 144, 216, 288].map((a) => (
          <ellipse
            key={a}
            cx="0"
            cy="-3.5"
            rx="1.65"
            ry="2.55"
            fill="#FFD166"
            opacity="0.92"
            transform={`rotate(${a})`}
          />
        ))}
        <circle cx="0" cy="0" r="1.5" fill="#FFF4C2" />
        <circle cx="0" cy="0" r="0.75" fill="#B81D28" />
      </g>
    </svg>
  );
}

/**
 * Golden apricot-blossom (Hoa Mai Vàng) branch corner spray — the Tết 2027 signature.
 * 5-petal metallic gold blossoms (#FFF0A8 -> #FFD166 -> #F59E0B) with crimson-orange pistils (#C83228)
 * and fine warm bronze-gold branches.
 */
export function TetBlossomCorner({
  compact = false,
  corners = "diagonal",
}: {
  compact?: boolean;
  corners?: "diagonal" | "top-right";
}) {
  const uid = useId();
  const petalGradId = `kf-tet-mai-${uid}`;
  const trSize = compact ? "h-12 w-12" : "h-24 w-24";
  const blSize = compact ? "h-10 w-10" : "h-20 w-20";

  const blossom = (cx: number, cy: number, r: number, rot: number, key: string) => (
    <g key={key} transform={`rotate(${rot} ${cx} ${cy})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse
          key={a}
          cx={cx}
          cy={cy - r * 0.64}
          rx={r * 0.44}
          ry={r * 0.64}
          fill={`url(#${petalGradId})`}
          transform={`rotate(${a} ${cx} ${cy})`}
        />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.31} fill="#FFF4BD" />
      <circle cx={cx} cy={cy} r={r * 0.17} fill="#C83228" />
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
          <radialGradient id={petalGradId} cx="50%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#FFF0A8" />
            <stop offset="58%" stopColor="#FFD166" />
            <stop offset="100%" stopColor="#F59E0B" />
          </radialGradient>
          <radialGradient id={`${petalGradId}-bg`} cx="94%" cy="6%" r="86%">
            <stop offset="0%" stopColor="#FFD166" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#FFD166" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="96" height="96" fill={`url(#${petalGradId}-bg)`} />
        {/* Fine bronze-gold branch */}
        <g stroke="#B8863B" strokeLinecap="round" opacity="0.68">
          <path d="M95 4 L71 21 M80 15 L74 10 M84 12 L88 16" fill="none" strokeWidth="1" />
          <path d="M93 9 L69 35 M78 26 L82 30" fill="none" strokeWidth="0.8" />
        </g>
        {/* Golden apricot blossoms */}
        {blossom(74, 18, 4.9, 12, "tr-b1")}
        {blossom(84, 10, 3.6, -20, "tr-b2")}
        {blossom(70, 34, 4.0, 30, "tr-b3")}
        {/* Golden buds */}
        <g fill="#FFD166" opacity="0.9">
          <circle cx="90" cy="20" r="1.5" />
          <circle cx="63" cy="25" r="1.25" />
          <circle cx="88" cy="30" r="1.15" />
        </g>
        {/* Scattered golden petals */}
        <g fill="#FFE8A3" opacity="0.52">
          <ellipse cx="82" cy="25" rx="1.45" ry="0.9" transform="rotate(24 82 25)" />
          <ellipse cx="61" cy="14" rx="1.25" ry="0.8" transform="rotate(-14 61 14)" />
          <ellipse cx="76" cy="41" rx="1.35" ry="0.85" transform="rotate(40 76 41)" />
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
              <stop offset="0%" stopColor="#FFD166" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#FFD166" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="96" height="96" fill={`url(#${petalGradId}-bg2)`} />
          <g stroke="#B8863B" strokeLinecap="round" opacity="0.58">
            <path d="M3 92 L23 77 M14 84 L10 88 M18 81 L22 85" fill="none" strokeWidth="0.9" />
          </g>
          {blossom(21, 79, 3.9, -10, "bl-b1")}
          {blossom(12, 86, 2.8, 18, "bl-b2")}
          <g fill="#FFD166" opacity="0.82">
            <circle cx="29" cy="89" r="1.2" />
            <circle cx="9" cy="77" r="1.05" />
          </g>
        </svg>
      ) : null}
    </div>
  );
}

/**
 * Crisp imperial golden lattice corner brackets (4 corners) for featured frames
 * such as the Feed Inspector, Desktop Widget, and Tết 2027 Theme Card.
 */
export function TetFiligreeCorners({ compact = false }: { compact?: boolean }) {
  const sizeClass = compact ? "h-4 w-4" : "h-5 w-5";
  const insetClass = compact ? "inset-1.5" : "inset-2";

  const cornerSvg = (rotClass: string) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={`h-full w-full ${rotClass}`}>
      <path
        d="M1.5 18 V1.5 H18"
        stroke="#FFD166"
        strokeOpacity="0.52"
        strokeWidth="1.2"
        strokeLinecap="square"
      />
      <path
        d="M5 13 V5 H13"
        stroke="#FFD166"
        strokeOpacity="0.34"
        strokeWidth="1"
        strokeLinecap="square"
      />
      <rect
        x="1.5"
        y="1.5"
        width="3.5"
        height="3.5"
        stroke="#FFD166"
        strokeOpacity="0.46"
        strokeWidth="0.95"
      />
    </svg>
  );

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute ${insetClass} z-[14] overflow-hidden`}
    >
      <span className={`absolute left-0 top-0 ${sizeClass}`}>{cornerSvg("")}</span>
      <span className={`absolute right-0 top-0 ${sizeClass}`}>{cornerSvg("rotate-90")}</span>
      <span className={`absolute bottom-0 right-0 ${sizeClass}`}>{cornerSvg("rotate-180")}</span>
      <span className={`absolute bottom-0 left-0 ${sizeClass}`}>{cornerSvg("-rotate-90")}</span>
    </div>
  );
}

/**
 * Organic, non-repeating golden confetti drift resting along the top edge of featured cards.
 */
function TetConfettiDriftSvg({
  insetClass,
  svgHeight,
  opacity = 0.88,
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
    const count = compact ? 12 : 22;
    const colors = ["#FFD166", "#FFE8A3", "#F59E0B", "#E63946", "#FFF0A8"];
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
      const y = 2.8 + rand() * 3.6;
      out.push({
        x,
        y,
        w: 1.3 + rand() * 1.6,
        h: 0.85 + rand() * 1.0,
        rot: rand() * 360,
        color: colors[Math.floor(rand() * colors.length)] ?? "#FFD166",
        op: 0.45 + rand() * 0.45,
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
        top: "-7px",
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
        opacity={0.86}
        compact
      />
    );
  }
  return (
    <TetConfettiDriftSvg insetClass="inset-x-3 w-[calc(100%-24px)]" svgHeight={8} opacity={0.88} />
  );
}

/**
 * Confetti ridge for cards, modals, composers, floating widgets.
 */
export function TetCardConfetti({
  insetClass = "inset-x-4 w-[calc(100%-32px)]",
  svgHeight = 9,
  opacity = 0.85,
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
 * Crisp 5-petal golden apricot-blossom mark drawn in clean vector style.
 */
export function TetBlossomMark({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="8" cy="8" r="1.45" fill="currentColor" stroke="none" />
      {[0, 72, 144, 216, 288].map((a) => (
        <path
          key={a}
          d="M8 8 C7.3 5.7, 6.2 3.8, 8 1.7 C9.8 3.8, 8.7 5.7, 8 8 Z"
          fill="currentColor"
          fillOpacity="0.24"
          transform={`rotate(${a} 8 8)`}
        />
      ))}
    </svg>
  );
}

/**
 * Whisper-soft golden apricot petal & dust rain for the crimson chat stream canvas.
 */
const CHAT_TET_PETALS: readonly TetPetalSpec[] = [
  {
    id: "ct-1",
    left: "12%",
    size: 2.5,
    opacity: 0.12,
    duration: 24,
    delay: -4,
    drift: 9,
    tint: "#FFD166",
  },
  {
    id: "ct-2",
    left: "31%",
    size: 2.9,
    opacity: 0.13,
    duration: 21,
    delay: -12,
    drift: -8,
    tint: "#FFE8A3",
  },
  {
    id: "ct-3",
    left: "52%",
    size: 2.3,
    opacity: 0.11,
    duration: 25,
    delay: -7,
    drift: 8,
    tint: "#F59E0B",
  },
  {
    id: "ct-4",
    left: "71%",
    size: 3.0,
    opacity: 0.13,
    duration: 20,
    delay: -16,
    drift: -9,
    tint: "#FFD166",
  },
  {
    id: "ct-5",
    left: "89%",
    size: 2.4,
    opacity: 0.12,
    duration: 23,
    delay: -9,
    drift: 8,
    tint: "#FFE8A3",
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
          ["--petal-drift" as string]: `${p.drift}px`,
        };
        return <span key={p.id} style={style} className="kf-tet-petal absolute rounded-[50%]" />;
      })}
    </div>
  );
}

/**
 * Crisp metallic-gold corner glow + delicate golden corner filigree tucked strictly into
 * the 4 corners of the Desktop Widget, leaving the central 85% photo completely unobstructed.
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
        <radialGradient id={tlId} cx="3%" cy="3%" r="24%">
          <stop offset="0%" stopColor="#FFE28A" stopOpacity="0.32" />
          <stop offset="55%" stopColor="#FFD166" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FFD166" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={trId} cx="97%" cy="3%" r="24%">
          <stop offset="0%" stopColor="#FFE28A" stopOpacity="0.34" />
          <stop offset="55%" stopColor="#FFD166" stopOpacity="0.09" />
          <stop offset="100%" stopColor="#FFD166" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={blId} cx="3%" cy="97%" r="22%">
          <stop offset="0%" stopColor="#FFE28A" stopOpacity="0.26" />
          <stop offset="55%" stopColor="#FFD166" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#FFD166" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={brId} cx="97%" cy="97%" r="22%">
          <stop offset="0%" stopColor="#FFE28A" stopOpacity="0.26" />
          <stop offset="55%" stopColor="#FFD166" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#FFD166" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="320" height="320" fill={`url(#${tlId})`} />
      <rect width="320" height="320" fill={`url(#${trId})`} />
      <rect width="320" height="320" fill={`url(#${blId})`} />
      <rect width="320" height="320" fill={`url(#${brId})`} />

      {/* Crisp imperial gold corner filigree brackets */}
      <g stroke="#FFD166" strokeOpacity="0.55" strokeWidth="1.2" fill="none">
        <path d="M9 34 V9 H34" />
        <path d="M14 26 V14 H26" strokeOpacity="0.34" strokeWidth="0.9" />
        <path d="M286 9 H311 V34" />
        <path d="M294 14 H306 V26" strokeOpacity="0.34" strokeWidth="0.9" />
        <path d="M9 286 V311 H34" />
        <path d="M14 294 V306 H26" strokeOpacity="0.34" strokeWidth="0.9" />
        <path d="M286 311 H311 V286" />
        <path d="M294 306 H306 V294" strokeOpacity="0.34" strokeWidth="0.9" />
      </g>

      {/* Scattered gold-dust & golden apricot petals in corners */}
      <g fill="#FFD166" opacity="0.62">
        <circle cx="296" cy="20" r="1.15" />
        <circle cx="304" cy="30" r="0.85" />
        <circle cx="286" cy="24" r="0.75" />
        <circle cx="24" cy="20" r="1.0" />
        <circle cx="16" cy="29" r="0.75" />
        <circle cx="20" cy="298" r="1.0" />
        <circle cx="30" cy="304" r="0.75" />
        <circle cx="299" cy="299" r="0.9" />
      </g>
      <g fill="#FFE8A3" opacity="0.5">
        <ellipse cx="290" cy="34" rx="1.35" ry="0.8" transform="rotate(28 290 34)" />
        <ellipse cx="28" cy="34" rx="1.25" ry="0.75" transform="rotate(-18 28 34)" />
        <ellipse cx="34" cy="294" rx="1.3" ry="0.8" transform="rotate(36 34 294)" />
      </g>
    </svg>
  );
}

/**
 * Mini glowing red-and-gold lantern garland hung along the top edge of the Desktop Widget.
 */
const WIDGET_TET_LANTERNS = [
  { id: "wt1", x: 38, y: 13.5, rx: 4.1, ry: 4.6 },
  { id: "wt2", x: 96, y: 16.5, rx: 3.8, ry: 4.3 },
  { id: "wt3", x: 160, y: 14.5, rx: 4.2, ry: 4.8 },
  { id: "wt4", x: 224, y: 16.5, rx: 3.8, ry: 4.3 },
  { id: "wt5", x: 282, y: 13.5, rx: 4.1, ry: 4.6 },
] as const;

export function TetWidgetLights() {
  const uid = useId();
  const bodyId = `kf-wt-ln-body-${uid}`;
  const glowId = `kf-wt-ln-glow-${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 30"
      preserveAspectRatio="xMidYMin meet"
      className="pointer-events-none absolute inset-x-0 top-0 z-[15] h-7 w-full opacity-95"
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFD166" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#E63946" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#E63946" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={bodyId} cx="45%" cy="38%" r="62%">
          <stop offset="0%" stopColor="#FFE8A3" />
          <stop offset="35%" stopColor="#FF594D" />
          <stop offset="80%" stopColor="#D61F2C" />
          <stop offset="100%" stopColor="#8A0E18" />
        </radialGradient>
      </defs>
      <path
        d="M6,2.5 Q82,16 160,9.5 T314,2.5"
        fill="none"
        stroke="rgba(255,209,102,0.34)"
        strokeWidth="0.9"
      />
      {WIDGET_TET_LANTERNS.map((b) => (
        <g key={b.id}>
          <circle cx={b.x} cy={b.y} r={b.ry * 2.2} fill={`url(#${glowId})`} />
          <line
            x1={b.x}
            y1={b.y - b.ry - 4}
            x2={b.x}
            y2={b.y - b.ry}
            stroke="rgba(255,209,102,0.55)"
            strokeWidth="0.65"
          />
          <rect
            x={b.x - b.rx * 0.48}
            y={b.y - b.ry - 0.9}
            width={b.rx * 0.96}
            height="1.15"
            rx="0.4"
            fill="#FFD166"
          />
          <ellipse
            cx={b.x}
            cy={b.y}
            rx={b.rx}
            ry={b.ry}
            fill={`url(#${bodyId})`}
            stroke="rgba(255,214,112,0.45)"
            strokeWidth="0.4"
          />
          <ellipse
            cx={b.x}
            cy={b.y}
            rx={b.rx * 0.52}
            ry={b.ry}
            fill="none"
            stroke="rgba(255,224,142,0.38)"
            strokeWidth="0.38"
          />
          <rect
            x={b.x - b.rx * 0.38}
            y={b.y + b.ry - 0.25}
            width={b.rx * 0.76}
            height="1.0"
            rx="0.35"
            fill="#FFD166"
          />
          <line
            x1={b.x}
            y1={b.y + b.ry + 0.8}
            x2={b.x}
            y2={b.y + b.ry + 4.2}
            stroke="#FFD166"
            strokeWidth="0.65"
            opacity="0.88"
          />
        </g>
      ))}
    </svg>
  );
}

/**
 * Curated 1-click Tet gradient swatches for Studio custom captions when the Tet theme is active.
 */
export const TET_STUDIO_GRADIENTS = [
  { id: "lacquer", label: "Đỏ Sơn Xuân", icon: "🏮", colors: ["#9E1422", "#3F0D18"] as const },
  { id: "apricot", label: "Vàng Mai", icon: "🌼", colors: ["#D9941A", "#5E3A08"] as const },
  { id: "jade", label: "Xanh Ngọc Xuân", icon: "🍀", colors: ["#2E7D5F", "#0F2E22"] as const },
] as const;
