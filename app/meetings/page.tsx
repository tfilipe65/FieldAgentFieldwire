import { companyPage } from "@/lib/auth";
import { MeetingList } from "@/app/ui/MeetingList";
import type { SP } from "@/app/ui/bits";

export default async function CompanyMeetings({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { canEdit } = await companyPage();
  return <MeetingList pid={null} canEdit={canEdit} sp={sp} />;
}
