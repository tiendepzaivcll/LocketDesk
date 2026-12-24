import {
  FIREBASE_AUTH_BASE,
  FIREBASE_VERIFY_CUSTOM_TOKEN_URL,
  LOCKET_API_BASE,
  resolveFirebaseApiKey,
} from "../config/endpoints.ts";
import { AuthError } from "../errors/index.ts";
import {
  type FirebaseAccountInfo,
  FirebaseAccountLookupSchema,
  FirebaseCustomTokenResponseSchema,
  FirebaseSignInResponseSchema,
  LocketTokenCallableResponseSchema,
  type LoginResult,
  type PhoneAuthOperation,
  SendCodeCallableResponseSchema,
  type SendVerificationCodeResult,
} from "../models/auth.ts";
import {
  type FirebaseAuthClientConfig,
  buildAnalyticsPayload,
  buildApiHeaders,
  buildFirebaseAuthHeaders,
} from "../protocol/device.ts";
import { decodeJwtPayload } from "../protocol/jwt.ts";
import { normalizePhoneNumber } from "../protocol/phone.ts";
import type { SessionManager } from "../session/manager.ts";
import type { HttpTransport } from "../transport/types.ts";

export interface SendVerificationCodeOptions {
  operation?: PhoneAuthOperation;
  usePasswordIfAvailable?: boolean;
  isRetry?: boolean;
}

export interface VerifyPhoneCodeOptions {
  didRetry?: boolean;
}

export class AuthModule {
  private readonly transport: HttpTransport;
  private readonly session: SessionManager;
  private readonly explicitApiKey: string | undefined;
  private readonly firebaseAuthConfig: FirebaseAuthClientConfig | undefined;

  constructor(
    transport: HttpTransport,
    session: SessionManager,
    firebaseApiKey?: string,
    firebaseAuthConfig?: FirebaseAuthClientConfig,
  ) {
    this.transport = transport;
    this.session = session;
    this.explicitApiKey = firebaseApiKey;
    this.firebaseAuthConfig = firebaseAuthConfig;
  }

  /**
   * Authenticates with Firebase Identity Toolkit using email and password and saves the session.
   */
  public async login(email: string, password: string): Promise<LoginResult> {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      throw new AuthError("Email and password must not be empty.");
    }

    const apiKey = resolveFirebaseApiKey(this.explicitApiKey);
    const device = await this.session.getDevice();
    const url = `${FIREBASE_AUTH_BASE}:signInWithPassword?key=${encodeURIComponent(apiKey)}`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildFirebaseAuthHeaders(device, this.firebaseAuthConfig),
      body: JSON.stringify({
        email: trimmedEmail,
        password,
        returnSecureToken: true,
      }),
    });

    const rawJson = safeParseJson(response.text);
    if (response.status !== 200) {
      const msg = extractIdentityError(rawJson) ?? `HTTP ${response.status}`;
      throw new AuthError(`Login failed: ${msg}`, response.status, rawJson);
    }

    const parsed = FirebaseSignInResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new AuthError("Unexpected Firebase signIn response shape.", response.status, rawJson);
    }

    const expiresInSec = Number(parsed.data.expiresIn);
    const expiresAtMs = Date.now() + expiresInSec * 1000;

    await this.session.setSession({
      uid: parsed.data.localId,
      email: parsed.data.email,
      idToken: parsed.data.idToken,
      refreshToken: parsed.data.refreshToken,
      expiresAtMs,
      device,
    });

    return {
      uid: parsed.data.localId,
      email: parsed.data.email,
      expiresAtMs,
      idTokenPreview: `${parsed.data.idToken.slice(0, 18)}...`,
    };
  }

  /**
   * Authenticates using phone number + password via `POST /signInWithPhonePassword`
   * followed by Firebase custom token exchange (`verifyCustomToken`).
   */
  public async loginWithPhonePassword(phone: string, password: string): Promise<LoginResult> {
    const normalizedPhone = normalizePhoneNumber(phone);
    if (!password) {
      throw new AuthError("Password must not be empty.");
    }

    const device = await this.session.getDevice();
    const url = `${LOCKET_API_BASE}/signInWithPhonePassword`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildApiHeaders(device),
      body: JSON.stringify({
        data: {
          phone: normalizedPhone,
          password,
          analytics: buildAnalyticsPayload(device),
        },
      }),
    });

    const rawJson = safeParseJson(response.text);
    const unwrapped = unwrapCallableResult(rawJson);

    if (response.status >= 400) {
      const msg = extractCallableError(unwrapped) ?? `HTTP ${response.status}`;
      throw new AuthError(`Phone login failed: ${msg}`, response.status, rawJson);
    }

    const parsed = LocketTokenCallableResponseSchema.safeParse(unwrapped);
    const innerStatus = parsed.success ? (parsed.data.status ?? response.status) : response.status;
    const customToken = parsed.success ? parsed.data.token : undefined;

    if (innerStatus !== 200 || !customToken) {
      const errMsg = extractCallableError(unwrapped) ?? `status ${innerStatus}`;
      throw new AuthError(
        `Phone login failed (${errMsg}). Check your phone number or password.`,
        innerStatus,
        rawJson,
      );
    }

    return this.exchangeCustomToken(customToken, { phone: normalizedPhone });
  }

  /**
   * Requests an SMS verification code via `POST /sendVerificationCode`.
   */
  public async sendPhoneVerificationCode(
    phone: string,
    options: SendVerificationCodeOptions = {},
  ): Promise<SendVerificationCodeResult> {
    const normalizedPhone = normalizePhoneNumber(phone);
    const device = await this.session.getDevice();
    const url = `${LOCKET_API_BASE}/sendVerificationCode`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildApiHeaders(device),
      body: JSON.stringify({
        data: {
          phone: normalizedPhone,
          operation: options.operation ?? "sign_in",
          use_password_if_available: options.usePasswordIfAvailable ?? false,
          is_retry: options.isRetry ?? false,
          platform: "ios",
          client_token: crypto.randomUUID(),
          analytics: buildAnalyticsPayload(device),
        },
      }),
    });

    const rawJson = safeParseJson(response.text);
    const unwrapped = unwrapCallableResult(rawJson);
    const parsed = SendCodeCallableResponseSchema.safeParse(unwrapped);
    const innerStatus = parsed.success ? (parsed.data.status ?? response.status) : response.status;
    const errors = parsed.success ? parsed.data.errors : undefined;

    if (response.status >= 400 || innerStatus >= 400 || (errors && errors.length > 0)) {
      const msg = extractCallableError(unwrapped) ?? `status ${innerStatus}`;
      throw new AuthError(
        `Failed to send verification code (${msg}). If the server requires AppCheck/reCAPTCHA for SMS OTP, try Phone + Password login instead.`,
        innerStatus,
        rawJson,
      );
    }

    return {
      status: innerStatus,
      method: parsed.success ? parsed.data.method : undefined,
      provider: parsed.success ? parsed.data.provider : undefined,
      raw: unwrapped,
    };
  }

  /**
   * Verifies an SMS OTP code via `POST /checkVerificationCode` and signs in with the returned custom token.
   */
  public async verifyPhoneCodeAndLogin(
    phone: string,
    verificationCode: string,
    options: VerifyPhoneCodeOptions = {},
  ): Promise<LoginResult> {
    const normalizedPhone = normalizePhoneNumber(phone);
    const trimmedCode = verificationCode.trim();
    if (!trimmedCode) {
      throw new AuthError("Verification code must not be empty.");
    }

    const device = await this.session.getDevice();
    const url = `${LOCKET_API_BASE}/checkVerificationCode`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildApiHeaders(device),
      body: JSON.stringify({
        data: {
          phone: normalizedPhone,
          verification_code: trimmedCode,
          did_retry: Boolean(options.didRetry),
          analytics: buildAnalyticsPayload(device),
        },
      }),
    });

    const rawJson = safeParseJson(response.text);
    const unwrapped = unwrapCallableResult(rawJson);

    if (response.status >= 400) {
      const msg = extractCallableError(unwrapped) ?? `HTTP ${response.status}`;
      throw new AuthError(`Verification code check failed: ${msg}`, response.status, rawJson);
    }

    const parsed = LocketTokenCallableResponseSchema.safeParse(unwrapped);
    const innerStatus = parsed.success ? (parsed.data.status ?? response.status) : response.status;
    const customToken = parsed.success ? parsed.data.token : undefined;

    if (innerStatus !== 200 || !customToken) {
      const msg = extractCallableError(unwrapped) ?? `status ${innerStatus}`;
      throw new AuthError(`Verification code invalid or expired (${msg}).`, innerStatus, rawJson);
    }

    return this.exchangeCustomToken(customToken, { phone: normalizedPhone });
  }

  /**
   * Exchanges a Firebase custom token for `idToken` + `refreshToken` via `verifyCustomToken`
   * and persists the authenticated session.
   */
  public async exchangeCustomToken(
    customToken: string,
    fallbackIdentity?: { phone?: string; email?: string },
  ): Promise<LoginResult> {
    const apiKey = resolveFirebaseApiKey(this.explicitApiKey);
    const device = await this.session.getDevice();
    const url = `${FIREBASE_VERIFY_CUSTOM_TOKEN_URL}?key=${encodeURIComponent(apiKey)}`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildFirebaseAuthHeaders(device, this.firebaseAuthConfig),
      body: JSON.stringify({
        token: customToken,
        returnSecureToken: true,
      }),
    });

    const rawJson = safeParseJson(response.text);
    if (response.status !== 200) {
      const msg = extractIdentityError(rawJson) ?? `HTTP ${response.status}`;
      throw new AuthError(`Custom token exchange failed: ${msg}`, response.status, rawJson);
    }

    const parsed = FirebaseCustomTokenResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new AuthError(
        "Unexpected Firebase verifyCustomToken response shape.",
        response.status,
        rawJson,
      );
    }

    let uid = "";
    let email = fallbackIdentity?.email ?? "";
    let phone = fallbackIdentity?.phone;

    try {
      const jwt = decodeJwtPayload(parsed.data.idToken);
      uid = jwt.user_id ?? jwt.sub ?? "";
      if (typeof jwt.email === "string" && jwt.email.length > 0) {
        email = jwt.email;
      }
      if (typeof jwt.phone_number === "string" && jwt.phone_number.length > 0) {
        phone = jwt.phone_number;
      }
    } catch {
      // Fall back to accounts:lookup below if JWT payload cannot be parsed
    }

    if (!uid) {
      const fbAccount = await this.lookupAccountByToken(parsed.data.idToken);
      uid = fbAccount?.localId ?? "";
      if (fbAccount?.email) email = fbAccount.email;
      if (fbAccount?.phoneNumber) phone = fbAccount.phoneNumber;
    }

    if (!uid) {
      throw new AuthError("Unable to determine user UID from exchanged idToken.");
    }

    const expiresInSec = Number(parsed.data.expiresIn);
    const expiresAtMs = Date.now() + expiresInSec * 1000;

    await this.session.setSession({
      uid,
      email,
      ...(phone !== undefined ? { phone } : {}),
      idToken: parsed.data.idToken,
      refreshToken: parsed.data.refreshToken,
      expiresAtMs,
      device,
    });

    return {
      uid,
      email,
      ...(phone !== undefined ? { phone } : {}),
      expiresAtMs,
      idTokenPreview: `${parsed.data.idToken.slice(0, 18)}...`,
    };
  }

  /**
   * Forces a refresh of the current session's JWT idToken.
   */
  public async refresh(): Promise<string> {
    return this.session.getValidIdToken(true);
  }

  /**
   * Queries Firebase Auth `accounts:lookup` for email, phoneNumber, and `photoUrl` of the signed-in account.
   */
  public async lookupFirebaseAccount(): Promise<FirebaseAccountInfo | null> {
    const idToken = await this.session.getValidIdToken();
    return this.lookupAccountByToken(idToken);
  }

  /**
   * Updates Firebase Auth `photoUrl` for the signed-in user and persists rotated tokens if returned.
   */
  public async updateFirebasePhotoUrl(photoUrl: string): Promise<void> {
    const current = await this.session.getSession();
    const idToken = await this.session.getValidIdToken();
    const apiKey = resolveFirebaseApiKey(this.explicitApiKey);
    const device = await this.session.getDevice();
    const url = `${FIREBASE_AUTH_BASE}:update?key=${encodeURIComponent(apiKey)}`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildFirebaseAuthHeaders(device, this.firebaseAuthConfig),
      body: JSON.stringify({
        idToken,
        photoUrl,
        returnSecureToken: true,
      }),
    });

    const rawJson = safeParseJson(response.text);
    if (response.status !== 200) {
      const msg = extractIdentityError(rawJson) ?? `HTTP ${response.status}`;
      throw new AuthError(`Firebase photoUrl update failed: ${msg}`, response.status, rawJson);
    }

    if (current && typeof rawJson === "object" && rawJson !== null) {
      const rec = rawJson as { idToken?: unknown; refreshToken?: unknown; expiresIn?: unknown };
      if (typeof rec.idToken === "string" && rec.idToken.length > 0) {
        const expiresInSec = Number(rec.expiresIn ?? 3600);
        const expiresAtMs =
          Number.isFinite(expiresInSec) && expiresInSec > 0
            ? Date.now() + expiresInSec * 1000
            : current.expiresAtMs;
        await this.session.setSession({
          ...current,
          idToken: rec.idToken,
          refreshToken:
            typeof rec.refreshToken === "string" && rec.refreshToken.length > 0
              ? rec.refreshToken
              : current.refreshToken,
          expiresAtMs,
        });
      }
    }
  }

  public async logout(): Promise<void> {
    await this.session.clearSession();
  }

  private async lookupAccountByToken(idToken: string): Promise<FirebaseAccountInfo | null> {
    const apiKey = resolveFirebaseApiKey(this.explicitApiKey);
    const device = await this.session.getDevice();
    const url = `${FIREBASE_AUTH_BASE}:lookup?key=${encodeURIComponent(apiKey)}`;

    const response = await this.transport.request({
      method: "POST",
      url,
      headers: buildFirebaseAuthHeaders(device, this.firebaseAuthConfig),
      body: JSON.stringify({ idToken }),
    });

    if (response.status !== 200) {
      return null;
    }

    const parsed = FirebaseAccountLookupSchema.safeParse(safeParseJson(response.text));
    if (!parsed.success || parsed.data.users.length === 0) {
      return null;
    }

    const first = parsed.data.users[0];
    if (!first) return null;

    return {
      localId: first.localId,
      email: first.email,
      phoneNumber: first.phoneNumber,
      photoUrl: first.photoUrl,
      displayName: first.displayName,
      emailVerified: first.emailVerified,
    };
  }
}

function safeParseJson(text: string): unknown {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return text;
  }
}

function unwrapCallableResult(payload: unknown): Record<string, unknown> {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return {};
  }
  const rec = payload as Record<string, unknown>;
  const inner = rec.result;
  if (typeof inner === "object" && inner !== null && !Array.isArray(inner)) {
    return inner as Record<string, unknown>;
  }
  return rec;
}

function extractCallableError(unwrapped: Record<string, unknown>): string | null {
  if (Array.isArray(unwrapped.errors) && unwrapped.errors.length > 0) {
    return JSON.stringify(unwrapped.errors);
  }
  if (typeof unwrapped.error === "string" && unwrapped.error.length > 0) {
    return unwrapped.error;
  }
  if (typeof unwrapped.error === "object" && unwrapped.error !== null) {
    const msg = (unwrapped.error as { message?: unknown }).message;
    if (typeof msg === "string" && msg.length > 0) return msg;
  }
  return null;
}

function extractIdentityError(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const err = (payload as { error?: unknown }).error;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    return typeof msg === "string" ? msg : null;
  }
  return typeof err === "string" ? err : null;
}
