import { describe, expect, test } from "bun:test";
import {
  sanitizeSafeCssColor,
  sanitizeTrustedMediaUrl,
} from "../../../apps/desktop/src/lib/security-sanitize.ts";
import {
  FIRESTORE_DATABASE_LOCKET,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  LocketClient,
  MemorySessionStore,
  ValidationError,
  assertSafeFirestoreId,
  createDefaultDeviceProfile,
  createHttpResponse,
  encodeFirestorePath,
} from "../src/index.ts";

function createTestClient(
  handler: (req: HttpRequest) => HttpResponse | Promise<HttpResponse>,
): LocketClient {
  const transport: HttpTransport = {
    request: async (req) => handler(req),
  };
  return new LocketClient({
    firebaseApiKey: "test-api-key",
    transport,
    sessionStore: new MemorySessionStore({
      uid: "me-uid",
      email: "me@example.com",
      idToken: "valid-id-token",
      refreshToken: "valid-refresh-token",
      expiresAtMs: Date.now() + 3_600_000,
      device: createDefaultDeviceProfile({ installationId: "1234567890123456789012" }),
    }),
  });
}

describe("P1-3: Firestore & Callable path/query injection hardening (SEC-20)", () => {
  test("assertSafeFirestoreId accepts clean identifiers and blocks traversal/query injection", () => {
    expect(assertSafeFirestoreId("abcDEF_123-456")).toBe("abcDEF_123-456");
    expect(assertSafeFirestoreId("conv:userA:userB")).toBe("conv:userA:userB");

    const malicious = [
      "",
      "   ",
      ".",
      "..",
      "../other",
      "conv/../../users/victim",
      "id?pageSize=9999",
      "id#fragment",
      "id with space",
      "foo\\bar",
      "a..b",
    ];
    for (const bad of malicious) {
      expect(() => assertSafeFirestoreId(bad, "testId")).toThrow(ValidationError);
    }
  });

  test("encodeFirestorePath rejects traversal, backslashes, query/fragment, and empty segments", () => {
    expect(encodeFirestorePath("users/me-uid/friends")).toBe("users/me-uid/friends");
    expect(encodeFirestorePath("/history/me-uid/entries/")).toBe("history/me-uid/entries");

    const badPaths = [
      "history/../users/victim",
      "history/me-uid?key=evil",
      "history/me-uid#frag",
      "history\\me-uid",
      "history//me-uid",
      "history/./me-uid",
    ];
    for (const p of badPaths) {
      expect(() => encodeFirestorePath(p)).toThrow(ValidationError);
    }
  });

  test("ChatModule, MomentsModule, FirestoreClient, and CallableClient reject untrusted IDs before network", async () => {
    let networkCalls = 0;
    const client = createTestClient(() => {
      networkCalls += 1;
      return createHttpResponse(200, {}, "{}");
    });

    await expect(client.chat.getMessages("../../users/victim/messages")).rejects.toThrow(
      ValidationError,
    );
    await expect(client.chat.getMessages("conv1?alt=json")).rejects.toThrow(ValidationError);
    await expect(client.chat.buildWebSocketConfig("userB&admin=true")).rejects.toThrow(
      ValidationError,
    );
    await expect(client.moments.getMomentViews("../otherMoment")).rejects.toThrow(ValidationError);
    await expect(
      client.firestore.getDocument(FIRESTORE_DATABASE_LOCKET, "history/../secret"),
    ).rejects.toThrow(ValidationError);
    await expect(client.callable.call("../evilEndpoint", {})).rejects.toThrow(ValidationError);
    await expect(client.callable.call("getLatestMomentV2?x=1", {})).rejects.toThrow(
      ValidationError,
    );

    expect(networkCalls).toBe(0);
  });
});

describe("P1-1: Overlay CSS color & trusted media URL sanitization (SEC-13, SEC-14)", () => {
  test("sanitizeSafeCssColor accepts valid hex/rgb/rgba and blocks CSS url()/injection payloads", () => {
    expect(sanitizeSafeCssColor("#fff")).toBe("#fff");
    expect(sanitizeSafeCssColor("#FF5F6D")).toBe("#FF5F6D");
    expect(sanitizeSafeCssColor("#112233CC")).toBe("#112233CC");
    expect(sanitizeSafeCssColor("rgb(12, 34, 56)")).toBe("rgb(12, 34, 56)");
    expect(sanitizeSafeCssColor("rgba(12, 12, 16, 0.78)")).toBe("rgba(12, 12, 16, 0.78)");
    expect(sanitizeSafeCssColor("rgba(255, 255, 255, 1.0)")).toBe("rgba(255, 255, 255, 1.0)");

    const attacks = [
      "url(https://attacker.example/track.png)",
      "#000), url(https://attacker.example/leak.gif",
      "red; background-image: url(https://attacker.example/x)",
      "var(--accent-amber)",
      "expression(alert(1))",
      "",
      null,
      123,
    ];
    for (const payload of attacks) {
      expect(sanitizeSafeCssColor(payload)).toBeNull();
    }
  });

  test("sanitizeTrustedMediaUrl allows only trusted HTTPS CDNs (and opt-in blob:)", () => {
    const allowed = [
      "https://firebasestorage.googleapis.com/v0/b/locket-img/o/users%2Fu1%2Fthumb.webp?alt=media",
      "https://storage.googleapis.com/locket-img/test.webp",
      "https://lh3.googleusercontent.com/a/avatar123",
      "https://cdn.locketcamera.com/static/icon.png",
      "https://i.scdn.co/image/ab67616d0000b2731234",
      "https://is1-ssl.mzstatic.com/image/thumb/Music/cover.jpg",
    ];
    for (const url of allowed) {
      expect(sanitizeTrustedMediaUrl(url)).toBe(url);
    }

    expect(sanitizeTrustedMediaUrl("blob:http://localhost:1420/abc-123")).toBeNull();
    expect(sanitizeTrustedMediaUrl("blob:http://localhost:1420/abc-123", { allowBlob: true })).toBe(
      "blob:http://localhost:1420/abc-123",
    );

    const blocked = [
      "http://firebasestorage.googleapis.com/v0/b/locket-img/o/test.webp",
      "https://tracker.evil.example/pixel.png",
      "https://firebasestorage.googleapis.com.evil.example/test.webp",
      "https://user:pass@firebasestorage.googleapis.com/test.webp",
      "https://firebasestorage.googleapis.com:8443/test.webp",
      "javascript:alert(1)",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "file:///etc/passwd",
      "",
      null,
    ];
    for (const bad of blocked) {
      expect(sanitizeTrustedMediaUrl(bad)).toBeNull();
    }
  });
});

describe("Authorization scoping & Ghost Mode client invariants (SEC-01, SEC-02, SEC-06)", () => {
  test("Firestore feed always scopes queries to signed-in user history/{meUid} even when filtering a foreign UID", async () => {
    const requests: HttpRequest[] = [];
    const client = createTestClient((req) => {
      requests.push(req);
      if (req.url.includes(":runQuery")) {
        return createHttpResponse(200, {}, JSON.stringify([{ readTime: "2026-12-18T00:00:00Z" }]));
      }
      return createHttpResponse(200, {}, JSON.stringify({ documents: [] }));
    });

    const feed = await client.moments.getFeed({
      source: "firestore",
      friendUid: "unfriended-stranger-uid",
      limit: 10,
      maxPages: 1,
      deletedMomentIds: new Set(),
    });

    expect(feed.items).toEqual([]);
    expect(requests).toHaveLength(1);
    const req = requests[0];
    expect(req?.url).toContain("/documents/history/me-uid:runQuery");
    expect(req?.url).not.toContain("unfriended-stranger-uid");
    const parsedBody = JSON.parse(String(req?.body)) as {
      structuredQuery: {
        from: Array<{ collectionId: string }>;
        where?: {
          fieldFilter?: { field?: { fieldPath: string }; value?: { stringValue: string } };
        };
      };
    };
    expect(parsedBody.structuredQuery.from[0]?.collectionId).toBe("entries");
    expect(parsedBody.structuredQuery.where?.fieldFilter?.field?.fieldPath).toBe("user");
    expect(parsedBody.structuredQuery.where?.fieldFilter?.value?.stringValue).toBe(
      "unfriended-stranger-uid",
    );
  });

  test("Ghost Mode markAsRead({ sendReadReceipt: false }) explicitly sends send_read_receipt=false", async () => {
    const requests: HttpRequest[] = [];
    const client = createTestClient((req) => {
      requests.push(req);
      return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200, data: {} } }));
    });

    await client.chat.markAsRead({
      conversationUid: "conv-123",
      sendReadReceipt: false,
    });
    expect(requests).toHaveLength(1);
    const body = JSON.parse(String(requests[0]?.body)) as {
      data: { conversation_uid: string; send_read_receipt: boolean };
    };
    expect(body.data.conversation_uid).toBe("conv-123");
    expect(body.data.send_read_receipt).toBe(false);
  });
});
