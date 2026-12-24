import { z } from "zod";

export const FriendshipStatusSchema = z.enum([
  "friends",
  "none",
  "current-user",
  "incoming-request",
  "outgoing-request",
  "incoming-follow-request",
  "outgoing-follow-request",
  "follower-waitlist",
]);

export type FriendshipStatus = z.infer<typeof FriendshipStatusSchema>;

export const RawFetchedUserSchema = z
  .object({
    uid: z.string().optional(),
    first_name: z.string().nullable().optional(),
    last_name: z.string().nullable().optional(),
    username: z.string().nullable().optional(),
    profile_picture_url: z.string().nullable().optional(),
    badge: z.string().nullable().optional(),
    birthday: z.string().nullable().optional(),
    celebrity: z.boolean().nullable().optional(),
    temp: z.boolean().nullable().optional(),
    friendship_status: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
  })
  .passthrough();

export interface UserProfile {
  uid: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  username: string | null;
  profilePictureUrl: string | null;
  badge: string | null;
  birthday: string | null;
  celebrity: boolean;
  temp: boolean;
  friendshipStatus: string | null;
  email: string | null;
  raw: Record<string, unknown>;
}

export function normalizeUserProfile(rawInput: unknown, fallbackUid = ""): UserProfile {
  const parsed = RawFetchedUserSchema.safeParse(rawInput);
  const rec = parsed.success
    ? parsed.data
    : typeof rawInput === "object" && rawInput !== null
      ? (rawInput as Record<string, unknown>)
      : {};

  const uid = typeof rec.uid === "string" && rec.uid.length > 0 ? rec.uid : fallbackUid;
  const firstName = typeof rec.first_name === "string" ? rec.first_name : null;
  const lastName = typeof rec.last_name === "string" ? rec.last_name : null;
  const username =
    typeof rec.username === "string" && rec.username.length > 0 ? rec.username : null;

  const fullName = [firstName, lastName].filter((s): s is string => Boolean(s?.trim())).join(" ");
  const displayName = fullName || (username ? `@${username}` : uid || "Unknown User");

  return {
    uid,
    firstName,
    lastName,
    displayName,
    username,
    profilePictureUrl: typeof rec.profile_picture_url === "string" ? rec.profile_picture_url : null,
    badge: typeof rec.badge === "string" ? rec.badge : null,
    birthday: typeof rec.birthday === "string" ? rec.birthday : null,
    celebrity: Boolean(rec.celebrity),
    temp: Boolean(rec.temp),
    friendshipStatus: typeof rec.friendship_status === "string" ? rec.friendship_status : null,
    email: typeof rec.email === "string" ? rec.email : null,
    raw:
      typeof rawInput === "object" && rawInput !== null
        ? (rawInput as Record<string, unknown>)
        : {},
  };
}
