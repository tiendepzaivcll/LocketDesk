import { LOCKET_API_BASE } from "../config/endpoints.ts";
import { ApiError, ValidationError } from "../errors/index.ts";
import type { SessionManager } from "../session/manager.ts";
import type { HttpTransport } from "../transport/types.ts";
import { buildAnalyticsPayload, buildApiHeaders } from "./device.ts";

const SAFE_CALLABLE_ENDPOINT_RE = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

export interface CallableEnvelope<T> {
  status: number;
  data: T | undefined;
  errors: unknown[] | undefined;
  raw: Record<string, unknown>;
}

/**
 * Client for Locket's Firebase HTTPS Callable backend (`https://api.locketcamera.com/<endpoint>`).
 */
export class LocketCallableClient {
  private readonly transport: HttpTransport;
  private readonly session: SessionManager;

  constructor(transport: HttpTransport, session: SessionManager) {
    this.transport = transport;
    this.session = session;
  }

  /**
   * Sends an authenticated POST request wrapped in `{ data: { ...payload, analytics } }`.
   * Automatically refreshes token once on HTTP 401 and preserves `status === 304` for pagination.
   */
  public async call<T = unknown>(
    endpoint: string,
    payload: Record<string, unknown> = {},
  ): Promise<CallableEnvelope<T>> {
    return this.executeCall<T>(endpoint, payload, false);
  }

  private async executeCall<T>(
    endpoint: string,
    payload: Record<string, unknown>,
    retriedAuth: boolean,
  ): Promise<CallableEnvelope<T>> {
    const token = await this.session.getValidIdToken(retriedAuth);
    const device = await this.session.getDevice();
    const normalizedEndpoint = endpoint.replace(/^\/+|\/+$/g, "");
    if (!SAFE_CALLABLE_ENDPOINT_RE.test(normalizedEndpoint)) {
      throw new ValidationError(`Invalid Locket callable endpoint "${endpoint}".`);
    }
    const url = `${LOCKET_API_BASE}/${normalizedEndpoint}`;

    const body = JSON.stringify({
      data: {
        ...payload,
        analytics: buildAnalyticsPayload(device),
      },
    });

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildApiHeaders(device, token),
      body,
    });

    if (response.status === 401 && !retriedAuth) {
      return this.executeCall<T>(endpoint, payload, true);
    }

    if (response.status === 304) {
      return {
        status: 304,
        data: undefined,
        errors: undefined,
        raw: { status: 304 },
      };
    }

    let parsed: unknown;
    try {
      parsed = response.text ? response.json() : {};
    } catch {
      throw new ApiError(
        `Invalid JSON from ${endpoint} (HTTP ${response.status})`,
        response.status,
        response.text.slice(0, 300),
      );
    }

    const root = asRecord(parsed) ?? {};
    const unwrapped = asRecord(root.result) ?? root;
    const envelopeStatus =
      typeof unwrapped.status === "number" ? unwrapped.status : response.status;
    const errors = Array.isArray(unwrapped.errors) ? unwrapped.errors : undefined;

    if (envelopeStatus === 304) {
      return {
        status: 304,
        data: undefined,
        errors,
        raw: unwrapped,
      };
    }

    if (response.status >= 400 || envelopeStatus >= 400 || (errors && errors.length > 0)) {
      const errorMessage = extractCallableError(unwrapped, response.status, endpoint);
      throw new ApiError(errorMessage, envelopeStatus, unwrapped);
    }

    const dataValue = ("data" in unwrapped ? unwrapped.data : unwrapped) as T | undefined;
    return {
      status: envelopeStatus,
      data: dataValue,
      errors,
      raw: unwrapped,
    };
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function extractCallableError(
  unwrapped: Record<string, unknown>,
  httpStatus: number,
  endpoint: string,
): string {
  const errors = unwrapped.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    return `${endpoint} error: ${JSON.stringify(errors)}`;
  }
  if (typeof unwrapped.error === "string") {
    return `${endpoint} error: ${unwrapped.error}`;
  }
  const errObj = asRecord(unwrapped.error);
  if (errObj && typeof errObj.message === "string") {
    return `${endpoint} error: ${errObj.message}`;
  }
  return `${endpoint} failed with status ${httpStatus}`;
}
