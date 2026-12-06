// Client-safe option lists and colours for RFIs, submittals, changes, meetings, safety and weather.
export type Opt = { key: string; label: string; color: string };
export const optOf = (list: readonly Opt[], k: string | null | undefined) => list.find((o) => o.key === k) ?? { key: k ?? "", label: k ?? "—", color: "#7a8796" };

export const RFI_STATUSES: readonly Opt[] = [
  { key: "draft", label: "Draft", color: "#7a8796" },
  { key: "open", label: "Open", color: "#2f80ed" },
  { key: "closed", label: "Closed", color: "#2ba24c" },
  { key: "void", label: "Void", color: "#a8b1bb" },
];
export const IMPACT: readonly Opt[] = [
  { key: "tbd", label: "TBD", color: "#7a8796" },
  { key: "none", label: "No impact", color: "#2ba24c" },
  { key: "yes", label: "Yes", color: "#e5484d" },
];

export const SUBMITTAL_STATUSES: readonly Opt[] = [
  { key: "draft", label: "Draft", color: "#7a8796" },
  { key: "open", label: "Open", color: "#2f80ed" },
  { key: "in_review", label: "In review", color: "#f5a524" },
  { key: "approved", label: "Approved", color: "#2ba24c" },
  { key: "approved_noted", label: "Approved as noted", color: "#4caf7a" },
  { key: "revise", label: "Revise and resubmit", color: "#e8801f" },
  { key: "rejected", label: "Rejected", color: "#e5484d" },
  { key: "closed", label: "Closed", color: "#8e4ec6" },
];
export const SUBMITTAL_DONE = ["approved", "approved_noted", "rejected", "closed"];
export const SUBMITTAL_KINDS = [
  ["shop_drawing", "Shop drawing"], ["product_data", "Product data"], ["sample", "Sample"], ["mock_up", "Mock-up"],
  ["calculation", "Calculation"], ["certificate", "Certificate / test report"], ["warranty", "Warranty"], ["om_manual", "O&M manual"], ["other", "Other"],
] as const;

export const CHANGE_STATUSES: readonly Opt[] = [
  { key: "draft", label: "Draft", color: "#7a8796" },
  { key: "pending", label: "Pending approval", color: "#f5a524" },
  { key: "approved", label: "Approved", color: "#2ba24c" },
  { key: "rejected", label: "Rejected", color: "#e5484d" },
  { key: "void", label: "Void", color: "#a8b1bb" },
];
export const CHANGE_REASONS = [
  ["owner_request", "Owner / client request"], ["design_change", "Design change"], ["unforeseen", "Unforeseen condition"],
  ["error_omission", "Error or omission"], ["code", "Code / authority requirement"], ["value_engineering", "Value engineering"], ["other", "Other"],
] as const;
export const SCOPES = [["tbd", "To be decided"], ["in_scope", "In scope"], ["out_of_scope", "Out of scope"]] as const;

export const MEETING_STATUSES: readonly Opt[] = [
  { key: "scheduled", label: "Scheduled", color: "#2f80ed" },
  { key: "held", label: "Held", color: "#2ba24c" },
  { key: "cancelled", label: "Cancelled", color: "#a8b1bb" },
];
/** Status of a minute item. An item that is not closed comes back in the next meeting of the same series. */
export const ITEM_STATUSES: readonly Opt[] = [
  { key: "open", label: "Open", color: "#2f80ed" },
  { key: "in_progress", label: "In progress", color: "#f5a524" },
  { key: "on_hold", label: "On hold", color: "#8e4ec6" },
  { key: "closed", label: "Closed", color: "#2ba24c" },
];
export const MEETING_SERIES = ["Production meeting", "Weekly site meeting", "Owner / architect / contractor", "Pre-construction", "Safety meeting", "Coordination (MEP)", "Subcontractor kick-off", "Snagging walk-through", "Other"];

export const SAFETY_KINDS: readonly (Opt & { incident: boolean; follow: boolean })[] = [
  { key: "incident", label: "Incident", color: "#e5484d", incident: true, follow: true },
  { key: "first_aid", label: "First aid", color: "#e8801f", incident: true, follow: true },
  { key: "near_miss", label: "Near miss", color: "#f5a524", incident: false, follow: true },
  { key: "hazard", label: "Hazard / unsafe condition", color: "#d49a00", incident: false, follow: true },
  { key: "inspection", label: "Inspection", color: "#2f80ed", incident: false, follow: false },
  { key: "toolbox_talk", label: "Toolbox talk", color: "#2ba24c", incident: false, follow: false },
  { key: "training", label: "Training / induction", color: "#8e4ec6", incident: false, follow: false },
];
export const SEVERITIES: readonly Opt[] = [
  { key: "low", label: "Low", color: "#2ba24c" },
  { key: "medium", label: "Medium", color: "#f5a524" },
  { key: "high", label: "High", color: "#e8801f" },
  { key: "critical", label: "Critical", color: "#e5484d" },
];

export const WEATHER: readonly (Opt & { icon: string })[] = [
  { key: "sunny", label: "Sunny", color: "#f5a524", icon: "☀️" },
  { key: "partly", label: "Partly cloudy", color: "#6aa7e8", icon: "⛅" },
  { key: "cloudy", label: "Overcast", color: "#8a97a6", icon: "☁️" },
  { key: "drizzle", label: "Light rain", color: "#4f8fd8", icon: "🌦️" },
  { key: "rain", label: "Rain", color: "#2f6fc4", icon: "🌧️" },
  { key: "storm", label: "Storm", color: "#5a3fb0", icon: "⛈️" },
  { key: "windy", label: "Strong wind", color: "#3aa3a3", icon: "💨" },
  { key: "fog", label: "Fog", color: "#9aa5b1", icon: "🌫️" },
  { key: "hot", label: "Extreme heat", color: "#e5484d", icon: "🥵" },
  { key: "cold", label: "Frost / cold", color: "#4aa8d8", icon: "🥶" },
];
export const IMPACTS: readonly Opt[] = [
  { key: "none", label: "No impact", color: "#2ba24c" },
  { key: "delayed", label: "Work delayed", color: "#f5a524" },
  { key: "stopped", label: "Work stopped", color: "#e5484d" },
];

export const COMMON_TRADES = [
  "Groundworks & drainage", "Concrete & structure", "Masonry / blockwork", "Carpentry & joinery", "Roofing & waterproofing", "Electrical", "Plumbing",
  "HVAC / air conditioning", "Plastering & render", "Tiling & flooring", "Painting", "Windows & doors", "Metalwork & railings", "Kitchens & fitted furniture",
  "Pool", "Landscaping", "Scaffolding & cranes",
];

/** Money. Pass the page's locale tag (from getT / useT) so Portuguese reads 1 234,56 €. */
export const eur = (n: number | null | undefined, tag = "en-GB") => (n == null ? "—" : n.toLocaleString(tag, { style: "currency", currency: "EUR" }));

/** Websites to check the weather on and cite as the source of a weather record. */
export const DEFAULT_PLAN_FOLDERS = ["Architectural", "Structural", "Electrical & ITED", "Water", "Sewer", "Stormwater", "Thermal & Acoustic", "HVAC", "Gas", "Others"];
export const TRADE_DOC_CATEGORIES = ["Plans & drawings", "Quotes", "Contracts", "Invoices", "Insurance & licences", "Site photos", "Incident photos & reports", "Other"];
export const WEATHER_SOURCES: { name: string; url: string }[] = [
  { name: "MSN Weather", url: "https://www.msn.com/pt-pt/meteorologia/previsao" },
  { name: "Meteoblue", url: "https://www.meteoblue.com/pt/tempo/semana" },
];
/** A source text becomes a link when it is a known site name or itself a web address. */
export const sourceUrl = (s: string | null | undefined) =>
  !s ? null : WEATHER_SOURCES.find((w) => w.name === s)?.url ?? (/^https?:\/\//i.test(s) ? s : null);
