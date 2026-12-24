import { afterEach, describe, expect, test } from "bun:test";
import {
  ConfigError,
  buildFirebaseAuthHeaders,
  createDefaultDeviceProfile,
  resolveFirebaseApiKey,
} from "../src/index.ts";

describe("BYOK Firebase API Key resolution", () => {
  const prevKeepframe = process.env.KEEPFRAME_FIREBASE_API_KEY;
  const prevLocket = process.env.LOCKET_FIREBASE_API_KEY;

  afterEach(() => {
    if (prevKeepframe === undefined) {
      Reflect.deleteProperty(process.env, "KEEPFRAME_FIREBASE_API_KEY");
    } else {
      process.env.KEEPFRAME_FIREBASE_API_KEY = prevKeepframe;
    }
    if (prevLocket === undefined) {
      Reflect.deleteProperty(process.env, "LOCKET_FIREBASE_API_KEY");
    } else {
      process.env.LOCKET_FIREBASE_API_KEY = prevLocket;
    }
  });

  test("prefers explicit override over environment variables", () => {
    process.env.KEEPFRAME_FIREBASE_API_KEY = "env-keepframe-key";
    process.env.LOCKET_FIREBASE_API_KEY = "env-legacy-key";
    expect(resolveFirebaseApiKey("  explicit-key  ")).toBe("explicit-key");
  });

  test("resolves KEEPFRAME_FIREBASE_API_KEY before legacy fallback", () => {
    process.env.KEEPFRAME_FIREBASE_API_KEY = "  keepframe-env-key  ";
    process.env.LOCKET_FIREBASE_API_KEY = "legacy-env-key";
    expect(resolveFirebaseApiKey()).toBe("keepframe-env-key");
  });

  test("falls back to LOCKET_FIREBASE_API_KEY when KEEPFRAME env is unset", () => {
    Reflect.deleteProperty(process.env, "KEEPFRAME_FIREBASE_API_KEY");
    process.env.LOCKET_FIREBASE_API_KEY = "legacy-env-key";
    expect(resolveFirebaseApiKey()).toBe("legacy-env-key");
  });

  test("throws ConfigError when no API key is provided", () => {
    Reflect.deleteProperty(process.env, "KEEPFRAME_FIREBASE_API_KEY");
    Reflect.deleteProperty(process.env, "LOCKET_FIREBASE_API_KEY");
    expect(() => resolveFirebaseApiKey()).toThrow(ConfigError);
  });

  test("builds iOS or Android restricted Firebase auth headers based on key config", () => {
    const profile = createDefaultDeviceProfile({ installationId: "1111222233334444555566" });
    const iosHeaders = buildFirebaseAuthHeaders(profile);
    expect(iosHeaders["X-Ios-Bundle-Identifier"]).toBe("com.locket.Locket");
    expect(iosHeaders["X-Android-Cert"]).toBeUndefined();

    const androidHeaders = buildFirebaseAuthHeaders(profile, {
      platform: "android",
      androidCertSha1: "aabbccddeeff00112233445566778899aabbccdd",
    });
    expect(androidHeaders["X-Android-Package"]).toBe("com.locket.Locket");
    expect(androidHeaders["X-Android-Cert"]).toBe("AABBCCDDEEFF00112233445566778899AABBCCDD");
    expect(androidHeaders["X-Ios-Bundle-Identifier"]).toBeUndefined();
  });
});
