import { describe, expect, test } from "bun:test";
import {
  AuthError,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  LocketClient,
  MemorySessionStore,
  ValidationError,
  createHttpResponse,
  decodeJwtPayload,
  normalizePhoneNumber,
} from "../src/index.ts";

function makeSyntheticJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("phone auth helpers and flows", () => {
  test("normalizePhoneNumber converts local Vietnamese and international formats to E.164", () => {
    expect(normalizePhoneNumber("0912345678")).toBe("+84912345678");
    expect(normalizePhoneNumber("091 234-5678")).toBe("+84912345678");
    expect(normalizePhoneNumber("84912345678")).toBe("+84912345678");
    expect(normalizePhoneNumber("+84912345678")).toBe("+84912345678");
    expect(normalizePhoneNumber("+14155552671")).toBe("+14155552671");

    expect(() => normalizePhoneNumber("")).toThrow(ValidationError);
    expect(() => normalizePhoneNumber("123")).toThrow(ValidationError);
    expect(() => normalizePhoneNumber("abc")).toThrow(ValidationError);
  });

  test("decodeJwtPayload extracts claims and rejects malformed JWTs", () => {
    const jwt = makeSyntheticJwt({
      user_id: "uid-phone-1",
      phone_number: "+84912345678",
      email: "user@example.com",
    });

    const decoded = decodeJwtPayload(jwt);
    expect(decoded.user_id).toBe("uid-phone-1");
    expect(decoded.phone_number).toBe("+84912345678");
    expect(decoded.email).toBe("user@example.com");

    expect(() => decodeJwtPayload("not-a-jwt")).toThrow(AuthError);
  });

  test("loginWithPhonePassword signs in via signInWithPhonePassword and verifyCustomToken", async () => {
    const requests: HttpRequest[] = [];
    const idToken = makeSyntheticJwt({
      user_id: "uid-phone-1",
      phone_number: "+84912345678",
    });

    const transport: HttpTransport = {
      async request(req: HttpRequest): Promise<HttpResponse> {
        requests.push(req);
        if (req.url.endsWith("/signInWithPhonePassword")) {
          const body = JSON.parse(String(req.body)) as {
            data: { phone: string; password: string };
          };
          expect(body.data.phone).toBe("+84912345678");
          expect(body.data.password).toBe("pw-secret");
          expect(req.headers?.Authorization).toBeUndefined();

          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              result: {
                status: 200,
                token: "custom-firebase-token",
              },
            }),
          );
        }

        if (req.url.includes("/verifyCustomToken")) {
          const body = JSON.parse(String(req.body)) as {
            token: string;
            returnSecureToken: boolean;
          };
          expect(body.token).toBe("custom-firebase-token");
          expect(body.returnSecureToken).toBe(true);

          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              idToken,
              refreshToken: "refresh-phone-1",
              expiresIn: "3600",
              isNewUser: false,
            }),
          );
        }

        throw new Error(`Unexpected URL: ${req.url}`);
      },
    };

    const client = new LocketClient({
      firebaseApiKey: "test-api-key",
      transport,
      sessionStore: new MemorySessionStore(),
    });

    const loginRes = await client.auth.loginWithPhonePassword("0912 345 678", "pw-secret");
    expect(loginRes.uid).toBe("uid-phone-1");
    expect(loginRes.phone).toBe("+84912345678");
    expect(requests).toHaveLength(2);

    const session = await client.session.getSession();
    expect(session?.uid).toBe("uid-phone-1");
    expect(session?.phone).toBe("+84912345678");
    expect(session?.refreshToken).toBe("refresh-phone-1");
  });

  test("loginWithPhonePassword rejects HTTP 200 with inner status 400", async () => {
    const transport: HttpTransport = {
      async request(): Promise<HttpResponse> {
        return createHttpResponse(
          200,
          {},
          JSON.stringify({
            result: {
              status: 400,
              error: "INVALID_PASSWORD",
            },
          }),
        );
      },
    };

    const client = new LocketClient({
      firebaseApiKey: "test-api-key",
      transport,
      sessionStore: new MemorySessionStore(),
    });

    await expect(client.auth.loginWithPhonePassword("0912345678", "wrong-pw")).rejects.toThrow(
      AuthError,
    );
  });

  test("sendPhoneVerificationCode and verifyPhoneCodeAndLogin complete OTP login flow", async () => {
    const idToken = makeSyntheticJwt({
      user_id: "uid-otp-1",
      phone_number: "+84987654321",
    });

    const transport: HttpTransport = {
      async request(req: HttpRequest): Promise<HttpResponse> {
        if (req.url.endsWith("/sendVerificationCode")) {
          const body = JSON.parse(String(req.body)) as {
            data: { phone: string; operation: string };
          };
          expect(body.data.phone).toBe("+84987654321");
          expect(body.data.operation).toBe("sign_in");
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              result: {
                status: 200,
                method: "sms",
                provider: "firebase",
              },
            }),
          );
        }

        if (req.url.endsWith("/checkVerificationCode")) {
          const body = JSON.parse(String(req.body)) as {
            data: { phone: string; verification_code: string };
          };
          expect(body.data.phone).toBe("+84987654321");
          expect(body.data.verification_code).toBe("123456");
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              result: {
                status: 200,
                token: "otp-custom-token",
              },
            }),
          );
        }

        if (req.url.includes("/verifyCustomToken")) {
          return createHttpResponse(
            200,
            {},
            JSON.stringify({
              idToken,
              refreshToken: "refresh-otp-1",
              expiresIn: "3600",
            }),
          );
        }

        throw new Error(`Unexpected URL: ${req.url}`);
      },
    };

    const client = new LocketClient({
      firebaseApiKey: "test-api-key",
      transport,
      sessionStore: new MemorySessionStore(),
    });

    const sendRes = await client.auth.sendPhoneVerificationCode("0987654321");
    expect(sendRes.status).toBe(200);
    expect(sendRes.method).toBe("sms");

    const loginRes = await client.auth.verifyPhoneCodeAndLogin("0987654321", "123456");
    expect(loginRes.uid).toBe("uid-otp-1");
    expect(loginRes.phone).toBe("+84987654321");
  });
});
