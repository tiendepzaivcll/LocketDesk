import { z } from "zod";

export const FirebaseSignInResponseSchema = z.object({
  localId: z.string().min(1),
  email: z.string(),
  idToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.union([z.string(), z.number()]),
  displayName: z.string().optional(),
});

export const FirebaseCustomTokenResponseSchema = z.object({
  idToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.union([z.string(), z.number()]),
  isNewUser: z.boolean().optional(),
});

export const LocketTokenCallableResponseSchema = z.object({
  status: z.number().optional(),
  token: z.string().min(1).optional(),
  error: z.unknown().optional(),
  errors: z.array(z.unknown()).optional(),
});

export const SendCodeCallableResponseSchema = z.object({
  status: z.number().optional(),
  method: z.string().optional(),
  provider: z.string().optional(),
  error: z.unknown().optional(),
  errors: z.array(z.unknown()).optional(),
});

export const FirebaseAccountLookupSchema = z.object({
  users: z
    .array(
      z
        .object({
          localId: z.string().optional(),
          email: z.string().optional(),
          phoneNumber: z.string().optional(),
          photoUrl: z.string().optional(),
          displayName: z.string().optional(),
          emailVerified: z.boolean().optional(),
        })
        .passthrough(),
    )
    .default([]),
});

export type PhoneAuthOperation =
  | "sign_in"
  | "registration"
  | "create_account"
  | "hybrid"
  | "change_number";

export interface SendVerificationCodeResult {
  status: number;
  method: string | undefined;
  provider: string | undefined;
  raw: Record<string, unknown>;
}

export interface LoginResult {
  uid: string;
  email: string;
  phone?: string;
  expiresAtMs: number;
  idTokenPreview: string;
}

export interface FirebaseAccountInfo {
  localId: string | undefined;
  email: string | undefined;
  phoneNumber: string | undefined;
  photoUrl: string | undefined;
  displayName: string | undefined;
  emailVerified: boolean | undefined;
}
