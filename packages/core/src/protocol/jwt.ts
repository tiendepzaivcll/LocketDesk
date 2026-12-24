import { AuthError } from "../errors/index.ts";

export interface LocketJwtPayload {
  user_id?: string;
  sub?: string;
  email?: string;
  phone_number?: string;
  exp?: number;
  iat?: number;
  name?: string;
  picture?: string;
  [key: string]: unknown;
}

function decodeBase64UrlUtf8(segment: string): string {
  const base64 = segment.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Decodes the payload segment of a Firebase/Locket JWT without verifying its signature.
 */
export function decodeJwtPayload(token: string): LocketJwtPayload {
  const parts = token.split(".");
  const payloadPart = parts[1];
  if (parts.length !== 3 || !payloadPart) {
    throw new AuthError("Malformed JWT: expected 3 dot-separated segments.");
  }

  try {
    const jsonText = decodeBase64UrlUtf8(payloadPart);
    const parsed: unknown = JSON.parse(jsonText);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new AuthError("Malformed JWT payload: expected JSON object.");
    }
    return parsed as LocketJwtPayload;
  } catch (err) {
    if (err instanceof AuthError) {
      throw err;
    }
    throw new AuthError("Failed to decode JWT payload.", undefined, undefined, err);
  }
}
