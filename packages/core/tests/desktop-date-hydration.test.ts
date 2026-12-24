import { describe, expect, test } from "bun:test";
import { selectStaleMomentUids } from "../../../apps/desktop/src/lib/cache-db.ts";
import {
  formatDateTimeFull,
  formatRelativeTimeVi,
  toValidDate,
} from "../../../apps/desktop/src/lib/media-utils.ts";

describe("media-utils date normalization (anti-crash guard)", () => {
  test("handles JSON-serialized ISO strings across cross-window broadcasts without crashing", () => {
    const iso = "2026-12-15T13:31:00.000Z";
    const parsed = toValidDate(iso);
    expect(parsed).toBeInstanceOf(Date);
    expect(() => formatRelativeTimeVi(iso)).not.toThrow();
    expect(() => formatDateTimeFull(iso)).not.toThrow();
    expect(formatDateTimeFull(iso)).not.toBe("--");
    expect(formatDateTimeFull(null)).toBe("--");
    expect(formatRelativeTimeVi(undefined)).toBe("Vừa xong");
  });

  test("selectStaleMomentUids keeps newest entries and evicts oldest beyond cap", () => {
    const entries = [
      { momentUid: "m-old-1", createdAtMs: 100 },
      { momentUid: "m-new-1", createdAtMs: 500 },
      { momentUid: "m-mid-1", createdAtMs: 300 },
      { momentUid: "m-new-2", createdAtMs: 400 },
      { momentUid: "m-old-2", createdAtMs: 200 },
    ];
    expect(selectStaleMomentUids(entries, 3)).toEqual(["m-old-2", "m-old-1"]);
    expect(selectStaleMomentUids(entries, 5)).toEqual([]);
  });
});
