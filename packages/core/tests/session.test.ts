import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  MemorySessionStore,
  type SessionData,
  SessionManager,
  createDefaultDeviceProfile,
  createHttpResponse,
} from "../src/index.ts";
import { FileSessionStore } from "../src/node.ts";

describe("SessionManager & FileSessionStore", () => {
  test("FileSessionStore saves, loads, and clears session atomically", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "keepframe-session-"));
    const sessionPath = path.join(tmpDir, "nested", "session.json");
    const store = new FileSessionStore(sessionPath);

    try {
      expect(await store.load()).toBeNull();

      const data: SessionData = {
        uid: "user-123",
        email: "user@example.com",
        idToken: "id-tok-1",
        refreshToken: "ref-tok-1",
        expiresAtMs: Date.now() + 3_600_000,
        device: createDefaultDeviceProfile({ installationId: "1111222233334444555566" }),
      };

      await store.save(data);
      const loaded = await store.load();
      expect(loaded).toEqual(data);

      await store.clear();
      expect(await store.load()).toBeNull();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test("single-flight refresh lock deduplicates concurrent token renewals", async () => {
    let refreshCalls = 0;
    const mockTransport: HttpTransport = {
      async request(req: HttpRequest): Promise<HttpResponse> {
        if (req.url.includes("securetoken.googleapis.com")) {
          refreshCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              id_token: "fresh-id-token",
              refresh_token: "fresh-refresh-token",
              expires_in: "3600",
              user_id: "user-123",
            }),
          );
        }
        throw new Error(`Unexpected URL: ${req.url}`);
      },
    };

    const nowMs = 1_700_000_000_000;
    const store = new MemorySessionStore({
      uid: "user-123",
      email: "user@example.com",
      idToken: "expiring-id-token",
      refreshToken: "old-refresh-token",
      // Within 60s expiry buffer
      expiresAtMs: nowMs + 30_000,
      device: createDefaultDeviceProfile(),
    });

    const manager = new SessionManager({
      store,
      transport: mockTransport,
      firebaseApiKey: "test-api-key",
      now: () => nowMs,
    });

    const tokens = await Promise.all([
      manager.getValidIdToken(),
      manager.getValidIdToken(),
      manager.getValidIdToken(),
      manager.getValidIdToken(),
      manager.getValidIdToken(),
    ]);

    expect(refreshCalls).toBe(1);
    expect(tokens).toEqual([
      "fresh-id-token",
      "fresh-id-token",
      "fresh-id-token",
      "fresh-id-token",
      "fresh-id-token",
    ]);

    const updated = await manager.getSession();
    expect(updated?.refreshToken).toBe("fresh-refresh-token");
    expect(updated?.expiresAtMs).toBe(nowMs + 3_600_000);
  });
});
