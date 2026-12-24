import type { UserProfile } from "./user.ts";

export interface FriendRecord {
  uid: string;
  profile: UserProfile | null;
}

export interface FriendRequestsResult {
  incoming: FriendRecord[];
  outgoing: FriendRecord[];
}

export interface FriendRecommendation {
  uid: string;
  mutualFriendCount: number;
  profile: UserProfile | null;
}
