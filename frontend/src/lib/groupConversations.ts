import type { Conversation } from "../api/chat";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Buckets by calendar day, newest first: Today, Yesterday, Previous 7 days, Previous 30 days, Older. */
export function groupConversations(conversations: Conversation[], now = new Date()) {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const buckets: [string, (daysAgo: number) => boolean][] = [
    ["Today", (d) => d <= 0],
    ["Yesterday", (d) => d === 1],
    ["Previous 7 days", (d) => d > 1 && d <= 7],
    ["Previous 30 days", (d) => d > 7 && d <= 30],
    ["Older", (d) => d > 30],
  ];
  const daysAgo = (c: Conversation) => {
    const updated = new Date(c.updated_at);
    const startOfDay = new Date(updated.getFullYear(), updated.getMonth(), updated.getDate()).getTime();
    return Math.round((startOfToday - startOfDay) / DAY_MS);
  };
  return buckets
    .map(([label, test]) => ({ label, items: conversations.filter((c) => test(daysAgo(c))) }))
    .filter((group) => group.items.length > 0);
}
