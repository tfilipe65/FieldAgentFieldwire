import { companyPage } from "@/lib/auth";
import { MeetingView } from "@/app/ui/MeetingView";
import type { SP } from "@/app/ui/bits";

export default async function CompanyMeeting({ params, searchParams }: { params: Promise<{ meetingId: string }>; searchParams: Promise<SP> }) {
  const { meetingId } = await params;
  const sp = await searchParams;
  const { canEdit } = await companyPage();
  return <MeetingView pid={null} canEdit={canEdit} meetingId={meetingId} sp={sp} />;
}
