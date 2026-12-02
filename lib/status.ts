// Client-safe: task statuses and their colours (Fieldwire's defaults: P1 / P2 / P3 / Completed / Verified).
export const STATUSES = [
  { key: "p1", label: "P1", color: "#e5484d" },
  { key: "p2", label: "P2", color: "#f5a524" },
  { key: "p3", label: "P3", color: "#2f80ed" },
  { key: "completed", label: "Completed", color: "#2ba24c" },
  { key: "verified", label: "Verified", color: "#8e4ec6" },
] as const;
export type StatusKey = (typeof STATUSES)[number]["key"];
export const statusOf = (k: string) => STATUSES.find((s) => s.key === k) ?? STATUSES[1];
export const OPEN_STATUSES: string[] = ["p1", "p2", "p3"];
export const ROLES = [
  { key: "admin", label: "Admin", help: "Everything, including settings and team" },
  { key: "member", label: "Member", help: "Create and edit tasks, plans, photos, forms" },
  { key: "follower", label: "Follower", help: "View everything and post messages" },
] as const;
export type Role = (typeof ROLES)[number]["key"];
