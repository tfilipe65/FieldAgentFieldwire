const P: Record<string, string> = {
  overview: "M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z",
  plans: "M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16",
  tasks: "M9 6h12M9 12h12M9 18h12M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17",
  photos: "M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  files: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5",
  forms: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h4",
  reports: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  messages: "M4 5h16v11H9l-5 4z",
  team: "M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15c3 0 8 1 8 5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 1-2-2 1-2-4-1-1 2h-2L8 3 4 4l1 2-2 2-2-1-1 4 2 1v2l-2 1 1 4 2-1 2 2-1 2 4 1 1-2h2l1 2 4-1-1-2 2-2 2 1 1-4-2-1z",
  milestones: "M12 3l9 9-9 9-9-9z",
  schedule: "M3 5h8v3H3zM9 10.5h10v3H9zM6 16h12v3H6z",
  budget: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 9c-.7-1-1.8-1.5-3.2-1.5-1.8 0-3.1 1-3.1 3s1.3 2.6 3.1 3 3.2 1 3.2 2.6-1.4 2.4-3.2 2.4c-1.4 0-2.5-.5-3.2-1.5M7.5 11h6M7.5 13.5h6",
  rfis: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.01",
  submittals: "M9 4h6v3H9zM7 5H5v16h14V5h-2M9 14l2 2 4-4",
  changes: "M4 8h14l-3-3M20 16H6l3 3",
  meetings: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3",
  safety: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  weather: "M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1A4.5 4.5 0 0 1 17 18z",
  trades: "M14.7 6.3a4 4 0 0 0-5 5L3 18l3 3 6.7-6.7a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z",
  back: "M15 5l-7 7 7 7",
};
export function Icon({ name }: { name: keyof typeof P | string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[name] ?? P.files} />
    </svg>
  );
}
