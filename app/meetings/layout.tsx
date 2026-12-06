import { requireUser } from "@/lib/auth";
import { TopBar } from "@/app/ui/TopBar";

/** The company's own area: meetings that belong to no single project. */
export default async function CompanyLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  return (
    <>
      <TopBar u={u} />
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>{children}</div>
    </>
  );
}
