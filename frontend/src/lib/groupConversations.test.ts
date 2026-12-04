import { expect, test } from "vitest";
import type { Conversation } from "../api/chat";
import { groupConversations } from "./groupConversations";

const conv = (id: number, updated_at: string): Conversation => ({
  id,
  title: `Chat ${id}`,
  is_active: true,
  created_at: updated_at,
  updated_at,
});

test("buckets by calendar day and drops empty groups", () => {
  const now = new Date(2026, 11, 4, 0, 30); // just after midnight
  const groups = groupConversations(
    [
      conv(1, new Date(2026, 11, 4, 0, 10).toISOString()),
      conv(2, new Date(2026, 11, 3, 23, 50).toISOString()), // 40 min ago, but yesterday
      conv(3, new Date(2026, 10, 28).toISOString()),
      conv(4, new Date(2026, 5, 1).toISOString()),
    ],
    now
  );

  expect(groups.map((g) => [g.label, g.items.map((c) => c.id)])).toEqual([
    ["Today", [1]],
    ["Yesterday", [2]],
    ["Previous 7 days", [3]],
    ["Older", [4]],
  ]);
});
