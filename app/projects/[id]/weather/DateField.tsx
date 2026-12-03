"use client";
import { useRouter } from "next/navigation";

/** The weather form's date: choosing another day loads that day's entry (or a blank form), so one day's values never carry over to another. */
export function DateField({ base, value }: { base: string; value: string }) {
  const router = useRouter();
  return (
    <input type="date" name="log_date" required defaultValue={value}
      onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) router.push(`${base}?m=${v.slice(0, 7)}&date=${v}#entry`); }} />
  );
}
