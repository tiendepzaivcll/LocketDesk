export interface Int64Value {
  "@type": "type.googleapis.com/google.protobuf.Int64Value";
  value: string;
}

const INT64_TYPE_URL = "type.googleapis.com/google.protobuf.Int64Value";

/**
 * Wraps an integer in Google Protobuf JSON Int64Value envelope as required by Locket Callable APIs.
 */
export function wrapInt64(val: number | string | bigint): Int64Value {
  return {
    "@type": INT64_TYPE_URL,
    value: typeof val === "bigint" ? val.toString() : String(Math.trunc(Number(val))),
  };
}

/**
 * Extracts a numeric value from either a raw number/numeric string or a Protobuf Int64Value object.
 */
export function unwrapInt64(input: unknown): number | null {
  if (typeof input === "number") {
    return Number.isFinite(input) ? input : null;
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof input === "object" && input !== null && "value" in input) {
    const raw = (input as { value: unknown }).value;
    return unwrapInt64(raw);
  }
  return null;
}

/**
 * Parses timestamps across Locket API & Firestore formats (`_seconds/_nanoseconds`, `seconds/nanoseconds`, ISO-8601, epoch).
 */
export function parseLocketTimestamp(input: unknown): Date | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    // Heuristic: values < 1e12 are Unix seconds, >= 1e12 are milliseconds
    const ms = input < 1_000_000_000_000 ? input * 1000 : input;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      return parseLocketTimestamp(Number(trimmed));
    }
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof input === "object") {
    const rec = input as Record<string, unknown>;
    const secRaw = rec._seconds ?? rec.seconds;
    const nanoRaw = rec._nanoseconds ?? rec.nanoseconds ?? 0;
    const sec = unwrapInt64(secRaw);
    if (sec !== null) {
      const nano = unwrapInt64(nanoRaw) ?? 0;
      const date = new Date(sec * 1000 + Math.floor(nano / 1_000_000));
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }
  return null;
}
