// Task links on the server: the page where a task is done, as an address
// inside Kivu Daily. Same rule as the database (is_app_path) and the app
// (src/os/taskLinks.ts): never another site.

export interface TaskLinkValue { link_path: string | null; link_label: string | null }

export function isAppPath(p: string | null | undefined): p is string {
  return !!p && p.length <= 300 && p.startsWith("/") && !p.startsWith("//") && !/[\\\s<>"'`]/.test(p) && !/^\/[a-z][a-z0-9+.-]*:/i.test(p);
}

export const link = (path: string, label: string): TaskLinkValue => ({ link_path: path, link_label: label.slice(0, 60) });

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

// The pages Mr. Kivu may point a drafted task to: where each kind of work is
// done. {id} is a driver, car, application… id from the numbers he read.
export const LINKABLE_PAGES: { path: string; what: string }[] = [
  { path: "/admin/driver-adjust", what: "Administration confirms drivers' money: payments, fines, adjustments" },
  { path: "/admin/driver-adjust?driver={driver id}", what: "the same, with one driver open" },
  { path: "/admin/missing", what: "papers and details still missing on cars, owners and drivers" },
  { path: "/fleet/drivers/{driver id}", what: "one driver's page" },
  { path: "/fleet/cars/{car id}", what: "one car's page" },
  { path: "/fleet/applications", what: "driver applications to review" },
  { path: "/fleet/applications?app={application id}", what: "one driver application (CV, papers) to approve or reject" },
  { path: "/fleet/days-off", what: "driver pauses / days off to approve" },
  { path: "/fleet/contracts", what: "driver contracts and papers" },
  { path: "/fleet/branding", what: "branding and devices" },
  { path: "/fleet/performance", what: "driver performance" },
  { path: "/recovery", what: "this Recovery week: who owes, payments" },
  { path: "/recovery?driver={driver id}", what: "one driver's line in this Recovery week" },
  { path: "/recovery/fines", what: "fines" },
  { path: "/finance/confirmations", what: "driver deposits to confirm" },
  { path: "/finance/ledger?view=waiting", what: "payments waiting to be checked or approved" },
  { path: "/finance/payroll", what: "payroll runs to approve" },
  { path: "/finance/staff", what: "staff contracts and pay" },
  { path: "/finance/agreements", what: "car owner agreements" },
  { path: "/trips/companies", what: "business clients, company trips to verify" },
  { path: "/trips/invoices", what: "company invoices" },
  { path: "/trips/commissions", what: "app commissions" },
  { path: "/call-center/on-shift", what: "our drivers on shift, who is offline" },
  { path: "/call-center/cases", what: "Call Center calls and cases" },
  { path: "/cases/{case id}", what: "one Call Center case" },
  { path: "/call-center/shifts", what: "Call Center shifts and agents" },
  { path: "/people/today", what: "everyone's tasks today" },
  { path: "/people/{person id}", what: "one staff member's page" },
  { path: "/company/budgets", what: "budgets to approve" },
  { path: "/product/inbox", what: "requests sent to IT" },
];

const PATTERNS = LINKABLE_PAGES.map((p) => new RegExp(`^${p.path.replace(/[?.]/g, (c) => `\\${c}`).replace(/\{[^}]+\}/g, UUID)}$`, "i"));

/** Mr. Kivu's link, kept only when it is one of LINKABLE_PAGES. */
export function linkFromDraft(path: unknown, label: unknown): TaskLinkValue {
  const p = typeof path === "string" ? path.trim() : "";
  if (!isAppPath(p) || !PATTERNS.some((re) => re.test(p))) return { link_path: null, link_label: null };
  const l = typeof label === "string" ? label.trim().slice(0, 60) : "";
  return { link_path: p, link_label: l || null };
}
