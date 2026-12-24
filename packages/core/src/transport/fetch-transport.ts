import { NetworkError } from "../errors/index.ts";
import {
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  createHttpResponse,
} from "./types.ts";

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Fetch-based transport useful for WebView / browser-like environments or tests.
 */
export class FetchHttpTransport implements HttpTransport {
  public async request(req: HttpRequest): Promise<HttpResponse> {
    const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const init: RequestInit = {
      method: req.method,
      signal: AbortSignal.timeout(timeoutMs),
      ...(req.headers !== undefined ? { headers: req.headers } : {}),
    };
    if (req.body !== undefined) {
      init.body = typeof req.body === "string" ? req.body : new Uint8Array(req.body);
    }

    try {
      const response = await fetch(req.url, init);
      const text = await response.text();
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      return createHttpResponse(response.status, headers, text);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new NetworkError(`Fetch request failed: ${message}`, undefined, undefined, err);
    }
  }
}
