import type { FriendRecord, MomentItem } from "@keepframe/core";

export function formatTimestampLocal(date: Date | null): string {
  if (!date) return "----/--/-- --:--";
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function formatFriendsTable(friends: FriendRecord[]): string {
  if (friends.length === 0) {
    return "No friends found.";
  }
  const lines = friends.map((friend, idx) => {
    const num = String(idx + 1).padStart(3, " ");
    const name = friend.profile?.displayName ?? "Unknown";
    const handle = friend.profile?.username ? `@${friend.profile.username}` : "(no username)";
    return `${num}. ${name} ${handle}  |  UID: ${friend.uid}`;
  });
  return lines.join("\n");
}

export function formatFeedTimeline(items: MomentItem[]): string {
  if (items.length === 0) {
    return "No moments found.";
  }

  return items
    .map((item, idx) => {
      const num = String(idx + 1).padStart(2, "0");
      const time = formatTimestampLocal(item.createdAt);
      const authorLabel = item.author
        ? `${item.author.displayName}${item.author.username ? ` (@${item.author.username})` : ""}`
        : item.userUid;
      const mediaKind = item.videoUrl ? "VIDEO" : "PHOTO";
      const caption = item.caption ? item.caption.replace(/\s+/g, " ").trim() : "(no caption)";
      const mediaUrl = item.videoUrl ?? item.imageUrl ?? item.thumbnailUrl ?? "(no url)";
      return [
        `[${num}] ${time} | ${authorLabel} | [${mediaKind}]`,
        `     Caption : ${caption}`,
        `     Moment  : ${item.momentUid} (source=${item.source})`,
        `     Media   : ${mediaUrl}`,
      ].join("\n");
    })
    .join("\n\n");
}

export interface DiagnoseRow {
  step: string;
  status: "PASS" | "FAIL" | "WARN";
  latencyMs: number;
  detail: string;
}

export function formatDiagnoseReport(rows: DiagnoseRow[]): string {
  const header = "STEP                                | STATUS | LATENCY  | DETAILS";
  const sep = "-".repeat(96);
  const body = rows.map((r) => {
    const step = r.step.padEnd(35, " ").slice(0, 35);
    const status = r.status.padEnd(6, " ");
    const latency = `${r.latencyMs}ms`.padStart(7, " ");
    return `${step} | ${status} | ${latency} | ${r.detail}`;
  });
  return [header, sep, ...body].join("\n");
}
