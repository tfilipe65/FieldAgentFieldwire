import { requireUser } from "@/lib/auth";
import { TopBar } from "@/app/ui/TopBar";
import { SeenWatcher } from "@/app/ui/SeenWatcher";
import { companyAlerts } from "@/lib/alerts";

/** The company's own area: meetings that belong to no single project. */
export default async function CompanyLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const n = await companyAlerts(u);
  return (
    <>
      <TopBar u={u} />
      <SeenWatcher projectId={0} prefix="" counts={{ meetings: n }} />
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>{children}</div>
    </>
  );
}
