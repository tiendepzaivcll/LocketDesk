import { describe, expect, test } from "bun:test";
import {
  buildAnalyticsPayload,
  buildApiHeaders,
  buildUserAgent,
  createDefaultDeviceProfile,
  decodeFirestoreFields,
  parseLocketTimestamp,
  unwrapInt64,
  wrapInt64,
} from "../src/index.ts";

describe("protocol helpers", () => {
  test("wrapInt64 and unwrapInt64 round-trip cleanly", () => {
    const wrapped = wrapInt64(1203);
    expect(wrapped).toEqual({
      "@type": "type.googleapis.com/google.protobuf.Int64Value",
      value: "1203",
    });
    expect(unwrapInt64(wrapped)).toBe(1203);
    expect(unwrapInt64("42")).toBe(42);
    expect(unwrapInt64(null)).toBeNull();
  });

  test("parseLocketTimestamp supports Firestore maps, ISO strings, and epoch numbers", () => {
    const fromMap = parseLocketTimestamp({ _seconds: 1700000000, _nanoseconds: 500_000_000 });
    expect(fromMap?.toISOString()).toBe("2023-11-14T22:13:20.500Z");

    const fromIso = parseLocketTimestamp("2026-10-14T08:08:31.822Z");
    expect(fromIso?.toISOString()).toBe("2026-10-14T08:08:31.822Z");

    const fromSeconds = parseLocketTimestamp(1700000000);
    expect(fromSeconds?.toISOString()).toBe("2023-11-14T22:13:20.000Z");

    expect(parseLocketTimestamp("")).toBeNull();
  });

  test("DeviceProfile builds authentic iOS User-Agent, headers, and analytics flags", () => {
    const profile = createDefaultDeviceProfile({
      installationId: "abcdef1234567890abcdef",
      hardwareModel: "iPhone16,1",
      iosVersion: "18.1.0",
      appVersion: "2.68.0",
      buildNumber: "2523",
    });

    expect(buildUserAgent(profile)).toBe("com.locket.Locket/2.68.0 iPhone/18.1.0 hw/iPhone16_1");
    expect(buildApiHeaders(profile, "jwt-token")).toEqual({
      "User-Agent": "com.locket.Locket/2.68.0 iPhone/18.1.0 hw/iPhone16_1",
      "Content-Type": "application/json; charset=utf-8",
      Accept: "*/*",
      "x-ios-bundle-identifier": "com.locket.Locket",
      Authorization: "Bearer jwt-token",
    });

    const analytics = buildAnalyticsPayload(profile);
    expect(analytics.platform).toBe("ios");
    expect(analytics.ios_version).toBe("2.68.0.2523");
    expect(analytics.installation_id).toBe("abcdef1234567890abcdef");
    expect(analytics.experiments.flag_18.value).toBe("1203");
  });

  test("decodeFirestoreFields recursively decodes maps, arrays, timestamps, ints, and nulls", () => {
    const decoded = decodeFirestoreFields({
      canonical_uid: { stringValue: "moment-1" },
      date: { timestampValue: "2026-10-14T08:08:31.822Z" },
      sent_to_all: { booleanValue: true },
      count: { integerValue: "5" },
      deleted_at: { nullValue: null },
      overlays: {
        arrayValue: {
          values: [
            {
              mapValue: {
                fields: {
                  overlay_id: { stringValue: "caption:standard" },
                  data: {
                    mapValue: {
                      fields: {
                        text: { stringValue: "Hello PC" },
                      },
                    },
                  },
                },
              },
            },
          ],
        },
      },
    });

    expect(decoded).toEqual({
      canonical_uid: "moment-1",
      date: "2026-10-14T08:08:31.822Z",
      sent_to_all: true,
      count: 5,
      deleted_at: null,
      overlays: [
        {
          overlay_id: "caption:standard",
          data: {
            text: "Hello PC",
          },
        },
      ],
    });
  });
});
