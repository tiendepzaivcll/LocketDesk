import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { type Plugin, defineConfig } from "vite";
import { NodeHttpsTransport } from "../../packages/core/src/transport/node-https-transport.ts";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(THIS_DIR, "../..");
const WORKSPACE_ENV_PATH = path.join(WORKSPACE_ROOT, ".env");
const WORKSPACE_SESSION_PATH = path.join(WORKSPACE_ROOT, ".keepframe-session.json");

const ALLOWED_DEV_HOSTS = new Set(["127.0.0.1:1420", "localhost:1420"]);
const ALLOWED_DEV_PROXY_HOSTS = new Set([
  "api.locketcamera.com",
  "locket.cam",
  "locket.camera",
  "www.locketcamera.com",
  "identitytoolkit.googleapis.com",
  "www.googleapis.com",
  "securetoken.googleapis.com",
  "firestore.googleapis.com",
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
]);
const MAX_DEV_BODY_BYTES = 16 * 1024 * 1024;

function isAllowedDevProxyUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    return ALLOWED_DEV_PROXY_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function devNativeBridgePlugin(): Plugin {
  const transport = new NodeHttpsTransport();

  return {
    name: "locket-dev-native-bridge",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__keepframe_dev", async (req, res, next) => {
        const hostHeader = String(req.headers.host ?? "").toLowerCase();
        const originHeader = req.headers.origin ? String(req.headers.origin).toLowerCase() : "";
        const devHeader = String(req.headers["x-keepframe-dev"] ?? "");
        const originAllowed =
          !originHeader ||
          originHeader === "http://127.0.0.1:1420" ||
          originHeader === "http://localhost:1420";

        if (!ALLOWED_DEV_HOSTS.has(hostHeader) || !originAllowed || devHeader !== "1") {
          res.statusCode = 403;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "Forbidden dev bridge request" }));
          return;
        }

        const subPath = (req.url ?? "").split("?")[0] ?? "";
        try {
          if (subPath === "/env" && req.method === "GET") {
            let apiKey =
              process.env.KEEPFRAME_FIREBASE_API_KEY ?? process.env.LOCKET_FIREBASE_API_KEY ?? "";
            if (!apiKey) {
              try {
                const envRaw = await fs.readFile(WORKSPACE_ENV_PATH, "utf8");
                const match =
                  envRaw.match(/^KEEPFRAME_FIREBASE_API_KEY=(.+)$/m) ??
                  envRaw.match(/^LOCKET_FIREBASE_API_KEY=(.+)$/m);
                apiKey = match?.[1]?.trim() ?? "";
              } catch {
                // ignore missing .env
              }
            }
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ firebaseApiKey: apiKey }));
            return;
          }

          if (subPath === "/session") {
            if (req.method === "GET") {
              try {
                const raw = await fs.readFile(WORKSPACE_SESSION_PATH, "utf8");
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(raw);
              } catch {
                res.statusCode = 404;
                res.end(JSON.stringify({ error: "No session" }));
              }
              return;
            }
            if (req.method === "PUT") {
              const rawBody = await readBody(req);
              await fs.writeFile(WORKSPACE_SESSION_PATH, rawBody.toString("utf8"), {
                encoding: "utf8",
                mode: 0o600,
              });
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true }));
              return;
            }
            if (req.method === "DELETE") {
              await fs.unlink(WORKSPACE_SESSION_PATH).catch(() => undefined);
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true }));
              return;
            }
          }

          if (subPath === "/http" && req.method === "POST") {
            const rawBody = await readBody(req);
            const payload = JSON.parse(rawBody.toString("utf8")) as {
              method: "GET" | "POST" | "PUT" | "DELETE";
              url: string;
              headers?: Record<string, string>;
              bodyText?: string;
              bodyBase64?: string;
              timeoutMs?: number;
            };

            if (!isAllowedDevProxyUrl(payload.url)) {
              res.statusCode = 403;
              res.setHeader("Content-Type", "application/json; charset=utf-8");
              res.end(JSON.stringify({ error: "Blocked dev proxy target URL" }));
              return;
            }

            const body =
              payload.bodyBase64 !== undefined
                ? Buffer.from(payload.bodyBase64, "base64")
                : payload.bodyText;

            const response = await transport.request({
              method: payload.method,
              url: payload.url,
              ...(payload.headers !== undefined ? { headers: payload.headers } : {}),
              ...(body !== undefined ? { body } : {}),
              ...(payload.timeoutMs !== undefined ? { timeoutMs: payload.timeoutMs } : {}),
            });

            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(
              JSON.stringify({
                status: response.status,
                headers: response.headers,
                text: response.text,
              }),
            );
            return;
          }

          next();
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      });
    },
  };
}

function readBody(req: NodeJS.ReadableStream): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;
    req.on("data", (chunk: Buffer | string) => {
      if (aborted) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      total += buf.byteLength;
      if (total > MAX_DEV_BODY_BYTES) {
        aborted = true;
        chunks.length = 0;
        reject(new Error("Dev bridge request body exceeds 16 MB limit."));
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });
    req.on("error", (err) => {
      if (!aborted) {
        aborted = true;
        reject(err);
      }
    });
  });
}

export default defineConfig({
  base: "./",
  envDir: WORKSPACE_ROOT,
  envPrefix: ["VITE_", "KEEPFRAME_", "LOCKET_"],
  clearScreen: false,
  plugins: [react(), tailwindcss(), devNativeBridgePlugin()],
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) {
            return "vendor-react";
          }
          if (id.includes("node_modules/dexie")) {
            return "vendor-dexie";
          }
          if (id.includes("node_modules/lucide-react")) {
            return "vendor-icons";
          }
          if (id.includes("packages/core") || id.includes("node_modules/zod")) {
            return "keepframe-core";
          }
          return undefined;
        },
      },
    },
  },
});
