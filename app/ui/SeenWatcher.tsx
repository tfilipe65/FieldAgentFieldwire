"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { markSeen } from "@/app/actions/alerts";

/** Opening a section marks what is new in it as seen and redraws the badges. prefix is "/projects/3", or "" for the company's own pages. */
export function SeenWatcher({ projectId, prefix, counts }: { projectId: number; prefix: string; counts: Record<string, number> }) {
  const pathname = usePathname();
  const router = useRouter();
  const key = JSON.stringify(counts);
  useEffect(() => {
    const section = Object.keys(counts).find((s) => counts[s] > 0 && (pathname === `${prefix}/${s}` || pathname.startsWith(`${prefix}/${s}/`)));
    if (section) markSeen(projectId, section).then(() => router.refresh());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, key]);
  return null;
}
