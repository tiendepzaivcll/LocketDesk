export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface HttpRequest {
  method: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  text: string;
  json<T = unknown>(): T;
}

/**
 * Runtime-agnostic HTTP transport abstraction.
 * Phase 1 uses NodeHttpsTransport; Phase 2 Tauri Desktop injects TauriHttpTransport.
 */
export interface HttpTransport {
  request(req: HttpRequest): Promise<HttpResponse>;
}

export function createHttpResponse(
  status: number,
  headers: Record<string, string>,
  text: string,
): HttpResponse {
  return {
    status,
    headers,
    text,
    json<T = unknown>(): T {
      return JSON.parse(text) as T;
    },
  };
}
