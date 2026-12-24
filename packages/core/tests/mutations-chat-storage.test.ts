import { describe, expect, test } from "bun:test";
import {
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  LOCKET_MAX_VIDEO_BYTES,
  LocketClient,
  MemorySessionStore,
  ValidationError,
  buildCaptionOverlay,
  compareIsoWeeks,
  createDefaultDeviceProfile,
  createHttpResponse,
  extractOverlayCaption,
  getCaptionPreset,
  getCaptionPresets,
  getCaptionSections,
  getIsoWeekDateRange,
  getIsoWeekInfo,
  getIsoWeeksInYear,
  normalizeOverlay,
  shiftIsoWeek,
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

describe("caption presets, storage, moments mutations, chat, and friends mutations", () => {
  test("caption presets load 158 entries and buildCaptionOverlay constructs valid payloads", () => {
    const presets = getCaptionPresets();
    expect(presets.length).toBeGreaterThanOrEqual(150);
    expect(getCaptionSections().length).toBeGreaterThanOrEqual(10);

    const party = getCaptionPreset("party_time");
    expect(party?.overlay_id).toBe("caption:party_time");

    const partyOverlay = buildCaptionOverlay({ noteType: "party_time" });
    expect(partyOverlay.overlay_id).toBe("caption:party_time");
    expect(partyOverlay.data.icon?.data).toBe(party?.icon ?? "");
    expect(partyOverlay.data.max_lines.value).toBe("1");

    const customOverlay = buildCaptionOverlay({
      text: "Hello PC",
      noteType: "standard",
      icon: "🔥",
      colors: ["#FF5F6D", "#FFC371"],
      textColor: "#FFFFFF",
    });
    expect(customOverlay.overlay_id).toBe("caption:standard");
    expect(customOverlay.alt_text).toBe("🔥 Hello PC");
    expect(customOverlay.data.background.material_blur).toBe("regular");
    expect(customOverlay.data.background.colors).toEqual(["#FF5F6D", "#FFC371"]);
  });

  test("storage uploads images and videos via 2-step resumable upload and rejects > 6MB video", async () => {
    const calls: HttpRequest[] = [];
    const client = createTestClient((req) => {
      calls.push(req);
      if (req.method === "POST" && req.url.includes("uploadType=resumable")) {
        expect(req.headers?.Authorization).toBe("Firebase valid-id-token");
        return createHttpResponse(
          200,
          { "x-goog-upload-url": "https://upload.example.invalid/session-1" },
          "{}",
        );
      }
      if (req.method === "PUT" && req.url === "https://upload.example.invalid/session-1") {
        return createHttpResponse(200, {}, JSON.stringify({ downloadTokens: "dl-tok-123" }));
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    const imgUrl = await client.storage.uploadMomentImage(new Uint8Array([1, 2, 3, 4]));
    expect(imgUrl).toContain("/b/locket-img/o/");
    expect(imgUrl).toContain("alt=media&token=dl-tok-123");

    const vidUrl = await client.storage.uploadMomentVideo(new Uint8Array([9, 8, 7]));
    expect(vidUrl).toContain("/b/locket-video/o/");
    expect(calls).toHaveLength(4);

    const oversized = new Uint8Array(LOCKET_MAX_VIDEO_BYTES + 1);
    await expect(client.storage.uploadMomentVideo(oversized)).rejects.toThrow(ValidationError);
  });

  test("moments postMoment, reactToMoment, getMomentViews, and deleteMoment work end-to-end", async () => {
    const client = createTestClient((req) => {
      if (req.url.endsWith("/postMomentV2")) {
        const body = JSON.parse(String(req.body)) as {
          data: {
            thumbnail_url: string;
            sent_to_all: boolean;
            sent_to_self_only: boolean;
            update_streak_for_yyyymmdd?: number;
          };
        };
        expect(body.data.thumbnail_url).toBe("https://example.invalid/thumb.webp");
        expect(body.data.sent_to_all).toBe(true);
        expect(body.data.update_streak_for_yyyymmdd).toBeGreaterThanOrEqual(20260101);
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: {
                canonical_uid: "moment-new-1",
                user: "me-uid",
                thumbnail_url: "https://example.invalid/thumb.webp",
                caption: "Hi",
              },
            },
          }),
        );
      }
      if (req.url.endsWith("/reactToMoment")) {
        return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200, data: {} } }));
      }
      if (req.url.endsWith("/getMomentViews")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: {
                count: 1,
                moment_views: [
                  { user: "friend-1", viewed_at: { _seconds: 1700000000, _nanoseconds: 0 } },
                ],
              },
            },
          }),
        );
      }
      if (req.url.includes("/moments/moment-new-1/reactions")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [
              {
                name: ".../reactions/r1",
                fields: {
                  user: { stringValue: "friend-1" },
                  string: { stringValue: "🔥" },
                  created_at: { timestampValue: "2026-12-15T10:00:00.000Z" },
                },
              },
            ],
          }),
        );
      }
      if (req.url.endsWith("/deleteMomentV2")) {
        return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200 } }));
      }
      throw new Error(`Unexpected URL: ${req.url}`);
    });

    const posted = await client.moments.postMoment({
      thumbnailUrl: "https://example.invalid/thumb.webp",
      caption: "Hi",
    });
    expect(posted.momentUid).toBe("moment-new-1");

    await client.moments.reactToMoment("moment-new-1", "🔥");

    const views = await client.moments.getMomentViews("moment-new-1");
    expect(views.count).toBe(1);
    expect(views.viewers[0]?.userUid).toBe("friend-1");
    expect(views.reactions[0]?.emoji).toBe("🔥");

    await client.moments.deleteMoment("moment-new-1");
  });

  test("chat lists conversations, fetches messages, sends standalone moment, supports Ghost Mode, and builds WS config", async () => {
    const client = createTestClient((req) => {
      if (req.url.includes("/users/me-uid/conversations")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [
              {
                name: ".../conversations/conv-1",
                fields: {
                  members: {
                    arrayValue: {
                      values: [{ stringValue: "me-uid" }, { stringValue: "peer-1" }],
                    },
                  },
                  unread_count: { integerValue: "2" },
                  is_read: { booleanValue: false },
                  latest_message: {
                    mapValue: {
                      fields: {
                        body: { stringValue: "Hello!" },
                        sender: { stringValue: "peer-1" },
                        created_at: { timestampValue: "2026-12-15T12:00:00.000Z" },
                      },
                    },
                  },
                },
              },
            ],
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
              data: [{ uid: "peer-1", first_name: "Peer", username: "peer1" }],
            },
          }),
        );
      }
      if (req.url.includes("/conversations/conv-1/messages")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [
              {
                name: ".../messages/msg-1",
                fields: {
                  sender: { stringValue: "peer-1" },
                  body: { stringValue: "\u200b" },
                  reply_moment: { stringValue: "m-99" },
                  created_at: { timestampValue: "2026-12-15T12:00:00.000Z" },
                },
              },
            ],
          }),
        );
      }
      if (req.url.endsWith("/sendChatMessageV2")) {
        const body = JSON.parse(String(req.body)) as {
          data: { msg: string; moment_uid: string | null };
        };
        expect(body.data.msg).toBe("\u200b");
        expect(body.data.moment_uid).toBe("m-99");
        return createHttpResponse(
          200,
          {},
          JSON.stringify({ result: { status: 200, data: { conversation_uid: "conv-1" } } }),
        );
      }
      if (req.url.endsWith("/markAsRead")) {
        const body = JSON.parse(String(req.body)) as {
          data: { send_read_receipt: boolean; conversation_uid: string };
        };
        expect(body.data.send_read_receipt).toBe(false);
        expect(body.data.conversation_uid).toBe("conv-1");
        return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200 } }));
      }
      throw new Error(`Unexpected URL: ${req.url}`);
    });

    const convs = await client.chat.listConversations();
    expect(convs).toHaveLength(1);
    expect(convs[0]?.peerProfile?.username).toBe("peer1");
    expect(convs[0]?.unreadCount).toBe(2);

    const msgs = await client.chat.getMessages("conv-1");
    expect(msgs[0]?.text).toBe("");
    expect(msgs[0]?.replyMomentUid).toBe("m-99");

    const sent = await client.chat.sendMessage({ receiverUid: "peer-1", momentUid: "m-99" });
    expect(sent.conversationUid).toBe("conv-1");

    await client.chat.markAsRead({ conversationUid: "conv-1", sendReadReceipt: false });

    const wsConfig = await client.chat.buildWebSocketConfig("peer-1");
    expect(wsConfig.url).toBe(
      "wss://api.locketcamera.com/wss_v2/chat?otherUserId=peer-1&userId=me-uid",
    );
    expect(wsConfig.headers.Authorization).toBe("Bearer valid-id-token");
  });

  test("friends mutations call expected Locket endpoints", async () => {
    const calledEndpoints: string[] = [];
    const client = createTestClient((req) => {
      calledEndpoints.push(new URL(req.url).pathname);
      return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200, data: {} } }));
    });

    await client.friends.sendFriendRequest("u1");
    await client.friends.acceptFriendRequest("u1");
    await client.friends.toggleFriendHidden("u1");
    await client.friends.blockUser("u1");

    expect(calledEndpoints).toEqual([
      "/sendFriendRequest",
      "/acceptFriendRequest",
      "/toggleFriendHidden",
      "/blockFriend",
    ]);
  });

  test("user.updateProfile, user.updateAvatar, and friends.listBlockedUsers work cleanly", async () => {
    let avatarUploaded = false;
    let firebaseUpdated = false;
    let profileUpdated = false;

    const client = createTestClient((req) => {
      if (req.url.includes("/b/locket-img/o/users%2Fme-uid%2Fpublic%2Fprofile_pic.webp")) {
        avatarUploaded = true;
        return createHttpResponse(200, {}, JSON.stringify({ downloadTokens: "avatar-tok" }));
      }
      if (req.url.includes(":update?key=")) {
        firebaseUpdated = true;
        const body = JSON.parse(String(req.body)) as { photoUrl: string };
        expect(body.photoUrl).toContain("avatar-tok");
        return createHttpResponse(
          200,
          {},
          JSON.stringify({ idToken: "new-id-tok", refreshToken: "new-ref-tok", expiresIn: "3600" }),
        );
      }
      if (req.url.endsWith("/changeProfileInfo")) {
        profileUpdated = true;
        return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200 } }));
      }
      if (req.url.endsWith("/fetchUserV2")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: { uid: "me-uid", first_name: "Alex", last_name: "Tran", username: "alextran" },
            },
          }),
        );
      }
      if (req.url.includes(":lookup?key=")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            users: [{ localId: "me-uid", photoUrl: "https://example.invalid/new-avatar.webp" }],
          }),
        );
      }
      if (req.url.includes("/documents/users/me-uid/blocked_users")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            documents: [{ name: ".../blocked_users/bad-user-1" }],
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
              data: [{ uid: "bad-user-1", first_name: "Blocked", username: "blocked1" }],
            },
          }),
        );
      }
      throw new Error(`Unexpected URL: ${req.url}`);
    });

    const updated = await client.user.updateProfile({ firstName: "Alex", birthday: "2000-01-01" });
    expect(profileUpdated).toBe(true);
    expect(updated.firstName).toBe("Alex");

    const avatarRes = await client.user.updateAvatar(new Uint8Array([1, 2, 3]));
    expect(avatarUploaded).toBe(true);
    expect(firebaseUpdated).toBe(true);
    expect(avatarRes.profilePictureUrl).toBe("https://example.invalid/new-avatar.webp");

    const blocked = await client.friends.listBlockedUsers();
    expect(blocked).toHaveLength(1);
    expect(blocked[0]?.uid).toBe("bad-user-1");
    expect(blocked[0]?.profile?.username).toBe("blocked1");
  });

  test("rollcall posts, comments, friend recommendations, and invite tokens work cleanly", async () => {
    const iso = getIsoWeekInfo(new Date(Date.UTC(2026, 11, 16)));
    expect(iso.isoYear).toBe(2026);
    expect(iso.isoWeek).toBeGreaterThanOrEqual(50);

    const client = createTestClient((req) => {
      if (req.url.endsWith("/getRollcallPosts")) {
        const body = JSON.parse(String(req.body)) as {
          data: { week_of_year: { value: string }; year: { value: string }; source: string };
        };
        expect(body.data.week_of_year.value).toBe(String(iso.isoWeek));
        expect(body.data.year.value).toBe(String(iso.isoYear));
        expect(body.data.source).toBe("banner");
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: {
                posts: [
                  {
                    uid: "rc-1",
                    user: "friend-1",
                    week_of_year: iso.isoWeek,
                    created_at: { _seconds: 1700000000, _nanoseconds: 0 },
                    items: [
                      {
                        uid: "item-1",
                        main_url: "https://example.invalid/rc1.webp",
                        thumbnail_url: "https://example.invalid/rc1_t.webp",
                        location: { name: "Ha Noi" },
                        reactions: [{ uid: "rx-1", user: "me-uid", reaction: "🔥" }],
                      },
                    ],
                    comments: [
                      {
                        uid: "c-1",
                        user: "friend-1",
                        body: "Nice week!",
                        post_item_uid: "item-1",
                      },
                    ],
                  },
                ],
              },
            },
          }),
        );
      }
      if (req.url.endsWith("/postRollcallComment")) {
        return createHttpResponse(200, {}, JSON.stringify({ result: { status: 200, data: {} } }));
      }
      if (req.url.endsWith("/getFriendRecommendations")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 200,
              data: {
                version: "1",
                recommendations: [{ user_uid: "rec-1", mutual_friend_count: 4 }],
              },
            },
          }),
        );
      }
      if (req.url.endsWith("/generateInviteToken")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({ result: { status: 200, data: { invite_token: "inv-xyz-123" } } }),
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
                { uid: "friend-1", first_name: "Linh", username: "linh" },
                { uid: "rec-1", first_name: "Nam", username: "nam99" },
              ],
            },
          }),
        );
      }
      throw new Error(`Unexpected URL: ${req.url}`);
    });

    const rc = await client.moments.getRollcallPosts({
      weekOfYear: iso.isoWeek,
      year: iso.isoYear,
    });
    expect(rc.posts).toHaveLength(1);
    expect(rc.posts[0]?.author?.username).toBe("linh");
    expect(rc.posts[0]?.items[0]?.locationName).toBe("Ha Noi");
    expect(rc.posts[0]?.comments[0]?.body).toBe("Nice week!");

    await client.moments.postRollcallComment({
      postUid: "rc-1",
      postUserUid: "friend-1",
      postItemUid: "item-1",
      body: "Quá đỉnh!",
    });

    const recs = await client.friends.getFriendRecommendations();
    expect(recs).toHaveLength(1);
    expect(recs[0]?.mutualFriendCount).toBe(4);
    expect(recs[0]?.profile?.username).toBe("nam99");

    const tok = await client.friends.generateInviteToken();
    expect(tok).toBe("inv-xyz-123");
  });

  test("ISO week helpers handle 53-week years and cross-year shifts accurately", () => {
    expect(getIsoWeeksInYear(2026)).toBe(53);
    expect(getIsoWeeksInYear(2025)).toBe(52);
    expect(shiftIsoWeek(2026, 1, -1)).toEqual({ isoYear: 2025, isoWeek: 52 });
    expect(shiftIsoWeek(2026, 53, 1)).toEqual({ isoYear: 2027, isoWeek: 1 });
    expect(
      compareIsoWeeks({ isoYear: 2027, isoWeek: 1 }, { isoYear: 2026, isoWeek: 53 }),
    ).toBeGreaterThan(0);

    const { start, end } = getIsoWeekDateRange(2026, 51);
    expect(end.getTime() - start.getTime()).toBe(6 * 86_400_000);
  });

  test("getRollcallPosts clamps future years, recovers from transient 502, and throws friendly error on persistent 502", async () => {
    const current = getIsoWeekInfo();
    const seenPayloads: Array<{ week: string; year: string }> = [];
    let attempt = 0;

    const recoveringClient = createTestClient(async (req) => {
      if (req.url.endsWith("/getRollcallPosts")) {
        attempt += 1;
        const body = JSON.parse(String(req.body)) as {
          data: { week_of_year: { value: string }; year: { value: string } };
        };
        seenPayloads.push({ week: body.data.week_of_year.value, year: body.data.year.value });
        if (attempt === 1) {
          return createHttpResponse(502, {}, "<html>502 Bad Gateway</html>");
        }
        return createHttpResponse(
          200,
          {},
          JSON.stringify({ result: { status: 200, data: { posts: [] } } }),
        );
      }
      throw new Error(`Unexpected URL: ${req.url}`);
    });

    const recovered = await recoveringClient.moments.getRollcallPosts({
      year: current.isoYear + 1,
      weekOfYear: 1,
      retryDelaysMs: [5, 5],
    });
    expect(attempt).toBe(2);
    expect(seenPayloads[0]).toEqual({
      week: String(current.isoWeek),
      year: String(current.isoYear),
    });
    expect(recovered.posts).toHaveLength(0);

    const brokenClient = createTestClient(async () =>
      createHttpResponse(502, {}, "<html>502 Bad Gateway</html>"),
    );
    await expect(
      brokenClient.moments.getRollcallPosts({
        year: current.isoYear,
        weekOfYear: current.isoWeek,
        forceRefresh: true,
        retryDelaysMs: [5],
      }),
    ).rejects.toThrow("Máy chủ Rollcall của Locket đang tạm gián đoạn");
  });

  test("extractOverlayCaption strips raw Apple SF symbol identifiers like clock.fill", () => {
    const ov = normalizeOverlay({
      overlay_type: "caption",
      overlay_id: "caption:time",
      alt_text: "clock.fill 8:31 CH",
      data: {
        icon: { type: "sf_symbol", data: "clock.fill" },
      },
    });
    expect(extractOverlayCaption([ov])).toBe("8:31 CH");
  });

  test("sendFriendRequest and getFriendRecommendations map Firebase App Check 401 into clear Vietnamese guidance", async () => {
    const appCheckClient = createTestClient(async (req) => {
      if (req.url.includes("securetoken.googleapis.com")) {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            id_token: "refreshed-id-token",
            refresh_token: "valid-refresh-token",
            expires_in: "3600",
            user_id: "me-uid",
          }),
        );
      }
      return createHttpResponse(
        401,
        {},
        JSON.stringify({ error: { message: "Unauthenticated", status: "UNAUTHENTICATED" } }),
      );
    });
    await expect(appCheckClient.friends.sendFriendRequest("target-uid")).rejects.toThrow(
      "Firebase App Check",
    );
    await expect(appCheckClient.friends.getFriendRecommendations()).rejects.toThrow(
      "Firebase App Check",
    );
  });
});
