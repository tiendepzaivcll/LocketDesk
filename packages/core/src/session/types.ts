import { z } from "zod";
import type { DeviceProfile } from "../protocol/device.ts";

export const DeviceProfileSchema = z.object({
  installationId: z.string().min(1),
  bundleId: z.string().min(1),
  appVersion: z.string().min(1),
  buildNumber: z.string().min(1),
  hardwareModel: z.string().min(1),
  modelName: z.string().min(1),
  iosVersion: z.string().min(1),
});

export const SessionDataSchema = z.object({
  uid: z.string().min(1),
  email: z.string(),
  phone: z.string().optional(),
  idToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAtMs: z.number().finite(),
  device: DeviceProfileSchema,
});

export interface SessionData {
  uid: string;
  email: string;
  phone?: string;
  idToken: string;
  refreshToken: string;
  expiresAtMs: number;
  device: DeviceProfile;
}

/**
 * Persistence abstraction for user authentication state.
 * Phase 1 uses FileSessionStore; Phase 2 Tauri uses OS Keyring / Stronghold.
 */
export interface SessionStore {
  load(): Promise<SessionData | null>;
  save(data: SessionData): Promise<void>;
  clear(): Promise<void>;
}
