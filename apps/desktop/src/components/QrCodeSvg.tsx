import { useMemo } from "react";
import { encode } from "uqr";

interface QrCodeSvgProps {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Pure React SVG QR code rendered locally offline via `uqr` (no external QR API, no innerHTML).
 */
export function QrCodeSvg({ value, size = 104, className = "" }: QrCodeSvgProps) {
  const { modules, pathData } = useMemo(() => {
    const qr = encode(value, { ecc: "M", border: 2 });
    const n = qr.size;
    let d = "";
    for (let y = 0; y < n; y += 1) {
      const row = qr.data[y];
      if (!row) continue;
      for (let x = 0; x < n; x += 1) {
        if (row[x]) {
          d += `M${x},${y}h1v1h-1z`;
        }
      }
    }
    return { modules: n, pathData: d };
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${modules} ${modules}`}
      role="img"
      aria-label={`Mã QR mời kết bạn ${value}`}
      shapeRendering="crispEdges"
      className={`rounded-xl bg-white p-1.5 shadow-sm ${className}`}
    >
      <rect width={modules} height={modules} fill="#FFFFFF" />
      <path d={pathData} fill="#09090B" />
    </svg>
  );
}
