import http from "node:http";
import https from "node:https";
import { NetworkError } from "../errors/index.ts";
import {
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  createHttpResponse,
} from "./types.ts";

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * HTTP transport backed by `node:https` / `node:http` to preserve exact header casing
 * and clean TLS behavior outside browser CORS constraints.
 */
export class NodeHttpsTransport implements HttpTransport {
  public async request(req: HttpRequest): Promise<HttpResponse> {
    const parsed = new URL(req.url);
    const isHttps = parsed.protocol === "https:";
    const client = isHttps ? https : http;
    const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const payloadBuffer =
      req.body === undefined
        ? undefined
        : typeof req.body === "string"
          ? Buffer.from(req.body, "utf8")
          : Buffer.from(req.body);

    const headers: Record<string, string> = { ...(req.headers ?? {}) };
    if (payloadBuffer !== undefined && !hasHeaderCaseInsensitive(headers, "content-length")) {
      headers["Content-Length"] = String(payloadBuffer.byteLength);
    }

    return new Promise<HttpResponse>((resolve, reject) => {
      let settled = false;
      const finishError = (err: NetworkError) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const request = client.request(
        parsed,
        {
          method: req.method,
          headers,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer | string) => {
            chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
          });
          res.on("end", () => {
            if (settled) return;
            settled = true;
            const text = Buffer.concat(chunks).toString("utf8");
            const normalizedHeaders: Record<string, string> = {};
            for (const [k, v] of Object.entries(res.headers)) {
              if (typeof v === "string") {
                normalizedHeaders[k.toLowerCase()] = v;
              } else if (Array.isArray(v)) {
                normalizedHeaders[k.toLowerCase()] = v.join(", ");
              }
            }
            resolve(createHttpResponse(res.statusCode ?? 0, normalizedHeaders, text));
          });
          res.on("error", (err) => {
            finishError(
              new NetworkError(
                `HTTP response stream error: ${err.message}`,
                undefined,
                undefined,
                err,
              ),
            );
          });
        },
      );

      request.setTimeout(timeoutMs, () => {
        request.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
      });

      request.on("error", (err) => {
        finishError(
          new NetworkError(
            `Network request failed for ${parsed.hostname}: ${err.message}`,
            undefined,
            undefined,
            err,
          ),
        );
      });

      if (payloadBuffer !== undefined) {
        request.write(payloadBuffer);
      }
      request.end();
    });
  }
}

function hasHeaderCaseInsensitive(headers: Record<string, string>, target: string): boolean {
  const lower = target.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}
