import { projectPage } from "@/lib/auth";
import { MeetingList } from "@/app/ui/MeetingList";
import { CompanyItems } from "@/app/ui/CompanyItems";
import type { SP } from "@/app/ui/bits";

export default async function Meetings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  return (
    <>
      <MeetingList pid={p.id} canEdit={canEdit} sp={sp} />
      <CompanyItems projectId={p.id} />
    </>
  );
}
