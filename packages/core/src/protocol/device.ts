import { DEFAULT_BUNDLE_ID } from "../config/endpoints.ts";
import { type Int64Value, wrapInt64 } from "./protobuf.ts";

export interface DevicePreset {
  model: string;
  name: string;
  hw: string;
  ios: string;
}

export const IOS_DEVICE_PRESETS: readonly DevicePreset[] = [
  { model: "iPhone14,2", name: "iPhone 13 Pro", hw: "hw/iPhone14_2", ios: "17.4.1" },
  { model: "iPhone14,5", name: "iPhone 13", hw: "hw/iPhone14_5", ios: "17.5.1" },
  { model: "iPhone15,2", name: "iPhone 14 Pro", hw: "hw/iPhone15_2", ios: "17.6.1" },
  { model: "iPhone15,3", name: "iPhone 14 Pro Max", hw: "hw/iPhone15_3", ios: "18.0.1" },
  { model: "iPhone16,1", name: "iPhone 15 Pro", hw: "hw/iPhone16_1", ios: "18.1.0" },
];

export interface DeviceProfile {
  installationId: string;
  bundleId: string;
  appVersion: string;
  buildNumber: string;
  hardwareModel: string;
  modelName: string;
  iosVersion: string;
}

export interface AnalyticsPayload {
  ios_version: string;
  experiments: {
    flag_18: Int64Value;
    flag_7: Int64Value;
    flag_10: Int64Value;
  };
  installation_id: string;
  platform: "ios";
}

/**
 * Creates a realistic iOS device profile matching Locket's expected client metadata.
 */
export function createDefaultDeviceProfile(overrides?: Partial<DeviceProfile>): DeviceProfile {
  const preset =
    IOS_DEVICE_PRESETS[Math.floor(Math.random() * IOS_DEVICE_PRESETS.length)] ??
    IOS_DEVICE_PRESETS[0];
  if (!preset) {
    throw new Error("IOS_DEVICE_PRESETS must not be empty");
  }

  const installationId =
    overrides?.installationId ?? crypto.randomUUID().replaceAll("-", "").slice(0, 22);

  return {
    installationId,
    bundleId: overrides?.bundleId ?? DEFAULT_BUNDLE_ID,
    appVersion: overrides?.appVersion ?? "2.68.0",
    buildNumber: overrides?.buildNumber ?? "2523",
    hardwareModel: overrides?.hardwareModel ?? preset.model,
    modelName: overrides?.modelName ?? preset.name,
    iosVersion: overrides?.iosVersion ?? preset.ios,
  };
}

export function buildUserAgent(profile: DeviceProfile): string {
  const hwTag = profile.hardwareModel.startsWith("hw/")
    ? profile.hardwareModel
    : `hw/${profile.hardwareModel.replace(",", "_")}`;
  return `${profile.bundleId}/${profile.appVersion} iPhone/${profile.iosVersion} ${hwTag}`;
}

export interface FirebaseAuthClientConfig {
  platform?: "ios" | "android";
  androidPackage?: string;
  androidCertSha1?: string;
}

export function buildFirebaseAuthHeaders(
  profile: DeviceProfile,
  authConfig?: FirebaseAuthClientConfig,
): Record<string, string> {
  if (authConfig?.platform === "android" && authConfig.androidCertSha1) {
    return {
      "User-Agent": buildUserAgent(profile),
      "X-Android-Package": authConfig.androidPackage ?? profile.bundleId,
      "X-Android-Cert": authConfig.androidCertSha1.trim().toUpperCase(),
      "Content-Type": "application/json",
      Accept: "*/*",
    };
  }
  return {
    "User-Agent": buildUserAgent(profile),
    "X-Ios-Bundle-Identifier": profile.bundleId,
    "Content-Type": "application/json",
    Accept: "*/*",
  };
}

export function buildApiHeaders(profile: DeviceProfile, idToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": buildUserAgent(profile),
    "Content-Type": "application/json; charset=utf-8",
    Accept: "*/*",
    "x-ios-bundle-identifier": profile.bundleId,
  };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

export function buildAnalyticsPayload(profile: DeviceProfile): AnalyticsPayload {
  return {
    ios_version: `${profile.appVersion}.${profile.buildNumber}`,
    experiments: {
      flag_18: wrapInt64(1203),
      flag_7: wrapInt64(800),
      flag_10: wrapInt64(505),
    },
    installation_id: profile.installationId,
    platform: "ios",
  };
}
