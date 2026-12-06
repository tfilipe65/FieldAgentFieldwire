import { projectPage } from "@/lib/auth";
import { MeetingView } from "@/app/ui/MeetingView";
import type { SP } from "@/app/ui/bits";

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string; meetingId: string }>; searchParams: Promise<SP> }) {
  const { id, meetingId } = await params;
  const sp = await searchParams;
  const { p, canEdit } = await projectPage(id);
  return <MeetingView pid={p.id} canEdit={canEdit} meetingId={meetingId} sp={sp} />;
}
