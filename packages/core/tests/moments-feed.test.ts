import { describe, expect, test } from "bun:test";
import {
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  LocketClient,
  MemorySessionStore,
  createDefaultDeviceProfile,
  createHttpResponse,
} from "../src/index.ts";

class MockRouterTransport implements HttpTransport {
  public readonly requests: HttpRequest[] = [];
  private readonly handler: (req: HttpRequest) => HttpResponse | Promise<HttpResponse>;

  constructor(handler: (req: HttpRequest) => HttpResponse | Promise<HttpResponse>) {
    this.handler = handler;
  }

  public async request(req: HttpRequest): Promise<HttpResponse> {
    this.requests.push(req);
    return this.handler(req);
  }
}

function createAuthenticatedClient(transport: HttpTransport): LocketClient {
  return new LocketClient({
    firebaseApiKey: "test-api-key",
    transport,
    sessionStore: new MemorySessionStore({
      uid: "me-uid",
      email: "me@example.com",
      idToken: "valid-token",
      refreshToken: "valid-refresh",
      expiresAtMs: Date.now() + 3_600_000,
      device: createDefaultDeviceProfile({ installationId: "1234567890123456789012" }),
    }),
  });
}

describe("auth, friends, and historical feed", () => {
  test("auth.login persists session and user.getProfile enriches self avatar", async () => {
    const transport = new MockRouterTransport((req) => {
      if (req.url.includes(":signInWithPassword")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            localId: "me-uid",
            email: "me@example.com",
            idToken: "tok-12345678901234567890",
            refreshToken: "ref-abc",
            expiresIn: "3600",
          }),
        );
      }
      if (req.url.endsWith("/fetchUserV2")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: {
                uid: "me-uid",
                first_name: "Minh",
                last_name: "Le",
                username: "minhle",
              },
            },
          }),
        );
      }
      if (req.url.includes(":lookup")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            users: [
              {
                localId: "me-uid",
                email: "me@example.com",
                photoUrl: "https://example.invalid/avatar.webp",
              },
            ],
          }),
        );
      }
      throw new Error(`Unhandled URL: ${req.url}`);
    });

    const client = new LocketClient({
      firebaseApiKey: "test-api-key",
      transport,
      sessionStore: new MemorySessionStore(),
    });

    const loginRes = await client.auth.login("me@example.com", "secret-pass");
    expect(loginRes.uid).toBe("me-uid");

    const profile = await client.user.getProfile();
    expect(profile.displayName).toBe("Minh Le");
    expect(profile.username).toBe("minhle");
    expect(profile.profilePictureUrl).toBe("https://example.invalid/avatar.webp");
  });

  test("friends.listFriends paginates Firestore and falls back to fetchUserV2 when fetchUsers fails", async () => {
    const transport = new MockRouterTransport((req) => {
      if (req.url.includes("/documents/users/me-uid/friends")) {
        const isPage2 = req.url.includes("pageToken=p2");
        if (!isPage2) {
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              documents: [
                {
                  name: "projects/locket-4252a/databases/(default)/documents/users/me-uid/friends/f1",
                },
              ],
              nextPageToken: "p2",
            }),
          );
        }
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [
              {
                name: "projects/locket-4252a/databases/(default)/documents/users/me-uid/friends/f2",
              },
            ],
          }),
        );
      }
      if (req.url.endsWith("/fetchUsers")) {
        return createHttpResponse(404, {}, JSON.stringify({ error: "not deployed" }));
      }
      if (req.url.endsWith("/fetchUserV2")) {
        const body = JSON.parse(String(req.body)) as { data: { user_uid: string } };
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: {
                uid: body.data.user_uid,
                first_name: `Friend-${body.data.user_uid}`,
                username: `user_${body.data.user_uid}`,
              },
            },
          }),
        );
      }
      throw new Error(`Unhandled URL: ${req.url}`);
    });

    const client = createAuthenticatedClient(transport);
    const friends = await client.friends.listFriends();

    expect(friends).toHaveLength(2);
    expect(friends[0]?.profile?.displayName).toBe("Friend-f1");
    expect(friends[1]?.profile?.username).toBe("user_f2");
  });

  test("getFeedViaApi paginates via sync_token, filters by friendUid, and stops cleanly on 304", async () => {
    const transport = new MockRouterTransport((req) => {
      if (req.url.includes("/documents/users/me-uid/friends")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [{ name: ".../friends/friend-a" }, { name: ".../friends/friend-b" }],
          }),
        );
      }
      if (req.url.endsWith("/getLatestMomentV2")) {
        const body = JSON.parse(String(req.body)) as {
          data: { sync_token?: string; excluded_users: string[] };
        };
        expect(body.data.excluded_users).toEqual(["friend-b"]);

        if (!body.data.sync_token) {
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              result: {
                status: 200,
                data: [
                  {
                    canonical_uid: "m2",
                    user: "friend-a",
                    thumbnail_url: "https://example.invalid/m2.webp",
                    date: { _seconds: 1700000200, _nanoseconds: 0 },
                    caption: "Second",
                  },
                ],
              },
            }),
          );
        }
        if (body.data.sync_token === "m2") {
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              result: {
                status: 200,
                data: [
                  {
                    canonical_uid: "m1",
                    user: "friend-a",
                    thumbnail_url: "https://example.invalid/m1.webp",
                    date: { _seconds: 1700000100, _nanoseconds: 0 },
                    overlays: [
                      {
                        overlay_type: "caption",
                        overlay_id: "caption:standard",
                        data: { text: "First overlay" },
                      },
                    ],
                  },
                ],
              },
            }),
          );
        }
        return createHttpResponse(304, {}, "");
      }
      throw new Error(`Unhandled URL: ${req.url}`);
    });

    const client = createAuthenticatedClient(transport);
    const res = await client.moments.getFeedViaApi({
      friendUid: "friend-a",
      limit: 5,
      maxPages: 5,
    });

    expect(res.source).toBe("api");
    expect(res.exhausted).toBe(true);
    expect(res.pagesFetched).toBe(3);
    expect(res.items.map((i) => i.momentUid)).toEqual(["m2", "m1"]);
    expect(res.items[1]?.caption).toBe("First overlay");
  });

  test("getFeedViaFirestore queries named DB locket, handles FAILED_PRECONDITION fallback, and excludes deleted_moments", async () => {
    let queryCount = 0;
    const transport = new MockRouterTransport((req) => {
      if (req.url.includes("/deleted_moments")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [
              {
                name: ".../deleted_moments/m-deleted",
                fields: { moment_uid: { stringValue: "m-deleted" } },
              },
            ],
          }),
        );
      }
      if (req.url.includes("/databases/locket/documents/history/me-uid:runQuery")) {
        queryCount += 1;
        const body = JSON.parse(String(req.body)) as {
          structuredQuery: { where?: unknown; startAt?: unknown };
        };
        if (body.structuredQuery.where) {
          // Simulate missing composite index on server
          return createHttpResponse(
            400,
            {},
            JSON.stringify({
              error: { status: "FAILED_PRECONDITION", message: "The query requires an index." },
            }),
          );
        }

        if (!body.structuredQuery.startAt) {
          return createHttpResponse(
            200,
            {},
            JSON.stringify([
              {
                document: {
                  name: ".../entries/m-deleted",
                  fields: {
                    canonical_uid: { stringValue: "m-deleted" },
                    user: { stringValue: "friend-a" },
                    date: { timestampValue: "2026-10-15T10:00:00.000Z" },
                    thumbnail_url: { stringValue: "https://example.invalid/del.webp" },
                  },
                },
              },
              {
                document: {
                  name: ".../entries/m-other",
                  fields: {
                    canonical_uid: { stringValue: "m-other" },
                    user: { stringValue: "friend-b" },
                    date: { timestampValue: "2026-10-14T10:00:00.000Z" },
                    thumbnail_url: { stringValue: "https://example.invalid/other.webp" },
                  },
                },
              },
            ]),
          );
        }

        return createHttpResponse(
          200,
          {},
          JSON.stringify([
            {
              document: {
                name: ".../entries/m-keep",
                fields: {
                  canonical_uid: { stringValue: "m-keep" },
                  user: { stringValue: "friend-a" },
                  date: { timestampValue: "2026-10-13T10:00:00.000Z" },
                  thumbnail_url: { stringValue: "https://example.invalid/keep.webp" },
                  caption: { stringValue: "Old memory" },
                },
              },
            },
          ]),
        );
      }
      throw new Error(`Unhandled URL: ${req.url}`);
    });

    const client = createAuthenticatedClient(transport);
    const res = await client.moments.getFeedViaFirestore({
      friendUid: "friend-a",
      limit: 5,
      pageSize: 2,
      maxPages: 5,
    });

    expect(queryCount).toBe(3);
    expect(res.source).toBe("firestore");
    expect(res.exhausted).toBe(true);
    expect(res.items.map((i) => i.momentUid)).toEqual(["m-keep"]);
    expect(res.items[0]?.caption).toBe("Old memory");
  });

  test("getFeed auto mode falls back to API when Firestore returns 403 and hydrates authors", async () => {
    const transport = new MockRouterTransport((req) => {
      if (req.url.includes("/deleted_moments")) {
        return createHttpResponse(200, {}, JSON.stringify({}));
      }
      if (req.url.includes("/databases/locket/documents/history/me-uid:runQuery")) {
        return createHttpResponse(
          403,
          {},
          JSON.stringify({ error: { status: "PERMISSION_DENIED", message: "Forbidden" } }),
        );
      }
      if (req.url.endsWith("/getLatestMomentV2")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: [
                {
                  canonical_uid: "m-api-1",
                  user: "friend-a",
                  thumbnail_url: "https://example.invalid/1.webp",
                  date: { _seconds: 1700000300, _nanoseconds: 0 },
                  caption: "From API",
                },
              ],
            },
          }),
        );
      }
      if (req.url.endsWith("/fetchUsers")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: [
                {
                  uid: "friend-a",
                  first_name: "Alice",
                  last_name: "Nguyen",
                  username: "alice",
                },
              ],
            },
          }),
        );
      }
      throw new Error(`Unhandled URL: ${req.url}`);
    });

    const client = createAuthenticatedClient(transport);
    const res = await client.moments.getFeed({ source: "auto", limit: 1, maxPages: 1 });

    expect(res.source).toBe("api");
    expect(res.fallbackReason).toContain("PERMISSION_DENIED");
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.author?.displayName).toBe("Alice Nguyen");
    expect(res.items[0]?.author?.username).toBe("alice");
  });

  test("getFeedViaFirestore lazy loads exact 30-item pages without skipping remaining docs", async () => {
    const allDocs = Array.from({ length: 35 }, (_, idx) => {
      const n = String(idx + 1).padStart(2, "0");
      const ts = new Date(Date.UTC(2026, 11, 15, 12, 0, 59 - idx)).toISOString();
      return {
        document: {
          name: `.../entries/m-${n}`,
          fields: {
            canonical_uid: { stringValue: `m-${n}` },
            user: { stringValue: "friend-a" },
            date: { timestampValue: ts },
            thumbnail_url: { stringValue: `https://example.invalid/${n}.webp` },
          },
        },
      };
    });

    const transport = new MockRouterTransport((req) => {
      if (req.url.includes("/deleted_moments")) {
        return createHttpResponse(200, {}, JSON.stringify({}));
      }
      if (req.url.includes("/databases/locket/documents/history/me-uid:runQuery")) {
        const body = JSON.parse(String(req.body)) as {
          structuredQuery: {
            limit: number;
            startAt?: { values?: Array<{ timestampValue?: string }> };
          };
        };
        const cursor = body.structuredQuery.startAt?.values?.[0]?.timestampValue;
        const filtered = cursor
          ? allDocs.filter((d) => d.document.fields.date.timestampValue < cursor)
          : allDocs;
        return createHttpResponse(
          200,
          {},
          JSON.stringify(filtered.slice(0, body.structuredQuery.limit)),
        );
      }
      throw new Error(`Unhandled URL: ${req.url}`);
    });

    const client = createAuthenticatedClient(transport);
    const deletedMomentIds = await client.moments.getDeletedMomentIds();

    const page1 = await client.moments.getFeedViaFirestore({
      limit: 30,
      maxPages: 2,
      deletedMomentIds,
    });
    expect(page1.items).toHaveLength(30);
    expect(page1.exhausted).toBe(false);
    expect(page1.items[0]?.momentUid).toBe("m-01");
    expect(page1.items[29]?.momentUid).toBe("m-30");
    expect(page1.nextSyncToken).toBe(page1.items[29]?.createdAtIso ?? null);

    const page2 = await client.moments.getFeedViaFirestore({
      limit: 30,
      maxPages: 2,
      ...(page1.nextSyncToken ? { syncToken: page1.nextSyncToken } : {}),
      deletedMomentIds,
    });
    expect(page2.items).toHaveLength(5);
    expect(page2.exhausted).toBe(true);
    expect(page2.items.map((i) => i.momentUid)).toEqual(["m-31", "m-32", "m-33", "m-34", "m-35"]);
  });
});
