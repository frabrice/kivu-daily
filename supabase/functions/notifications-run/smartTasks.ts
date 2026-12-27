import { daysUntilDate, shiftDay } from "../_shared/depositRules.ts";
import { Ctx, day, plural, rows, rwf } from "./core.ts";
import { activeStandings, car, loadDeposits, loadDrivers, PAUSE_REASON } from "./drivers.ts";
import { openTransactions, TYPE_LABEL } from "./finance.ts";
import { carsWithoutDriver, loadFlaggedStories } from "./operations.ts";
import { isOverdue, isResponseOverdue, loadTickets, UNRESOLVED } from "./tickets.ts";
import { DriverState, needsCall, presenceOf, stateOf } from "../_shared/onShift.ts";
import { isAppPath, link, TaskLinkValue } from "../_shared/taskLinks.ts";

// Smart tasks: created from live data, only when there is real work, with
// the specifics (who, how much) in the task, and completed automatically
// when the work is done. Runs on every notifications-run (every 5 minutes
// and on events). One task per person per day per kind (smart_key).
//
// Each kind returns:
// - assignments: who should have work today and the items it covers
// - open: every item still open anywhere (an item missing from it is done,
//   even for someone no longer assigned - e.g. an agent whose shift ended)

// to: the page for this one item (a driver's line, a case), shown as a link.
export interface SmartItem { id: string; label: string; detail?: string; to?: string }
interface StoredItem extends SmartItem { done: boolean }
interface Assignment { userId: string; items: SmartItem[] }
interface SmartResult { assignments: Assignment[]; open: Set<string> }

interface ListKind {
  key: string; priority: "normal" | "high"; due: string | null;
  title: (open: number) => string; doneTitle: string; intro: string;
  compute: (ctx: Ctx) => Promise<SmartResult>;
  // A standing duty with a live list: the items are exactly what compute
  // returns now (done = not open), the title counts them, and it completes
  // itself when nothing is open (a tick by hand doesn't hold).
  live?: (left: number, total: number) => string;
  // The page where the work is done: the task's button (see _shared/taskLinks.ts).
  link?: TaskLinkValue | ((items: StoredItem[]) => TaskLinkValue);
}
interface TargetKind {
  key: string; priority: "normal" | "high"; due: string | null; target: number;
  title: (done: number, target: number) => string; intro: string;
  compute: (ctx: Ctx) => Promise<{ userId: string; done: number }[]>;
  link?: TaskLinkValue;
}

interface TaskRow {
  id: string; user_id: string; title: string; completed: boolean; auto_completed: boolean;
  smart_key: string; smart_items: StoredItem[] | null; smart_total: number | null; smart_done: number | null;
  link_path: string | null; link_label: string | null;
}

const one = (ctx: Ctx, duty: string) => ctx.responsibilities[duty] ?? null;
const md = (ctx: Ctx) => ctx.profiles.find((p) => p.role === "managing_director" && p.is_active)?.id ?? null;
const assign = (userId: string | null, items: SmartItem[]): Assignment[] => (userId && items.length ? [{ userId, items }] : []);
const setOf = (items: SmartItem[]) => new Set(items.map((i) => i.id));

async function onShiftAgents(ctx: Ctx): Promise<string[]> {
  const open = await rows<{ agent_id: string }>(ctx.db.from("call_center_shifts").select("agent_id").eq("status", "open"));
  return [...new Set(open.map((s) => s.agent_id))].sort();
}

const finance = (ctx: Ctx) => ctx.responsibilities["route_finance"] ?? null;
// First week of app commissions to enter (Mon 5 Oct 2026, due Fri 16 Oct).
const COMMISSIONS_START = "2026-10-05";

// Administration's approvals: payroll when that's all there is, else the payments waiting.
const mdApprovalsLink = (items: StoredItem[]) => {
  const open = items.filter((i) => !i.done);
  return open.length && open.every((i) => i.id.startsWith("run:")) ? link("/finance/payroll", "Open Payroll runs")
    : open.length && open.every((i) => i.id.startsWith("removal:")) ? link("/finance/staff", "Open Staff & contracts")
    : link("/finance/ledger?view=waiting", "Open what's waiting for you");
};
// One case: that case; several: the list.
const casesLink = (items: StoredItem[]) => {
  const open = items.filter((i) => !i.done);
  return open.length === 1 ? link(`/cases/${open[0].id}`, "Open the case") : link("/me/cases", "Open your cases");
};
const linkOf = (kind: { link?: TaskLinkValue | ((items: StoredItem[]) => TaskLinkValue) }, items: StoredItem[]): TaskLinkValue | Record<string, never> => {
  const l = typeof kind.link === "function" ? kind.link(items) : kind.link;
  return l && isAppPath(l.link_path) ? l : {};
};

const LIST_KINDS: ListKind[] = [
  {
    key: "pauses_to_review", priority: "normal", due: "12:00",
    link: link("/fleet/days-off", "Open Days off"),
    title: (n) => `Approve or reject ${plural(n, "driver pause")}`, doneTitle: "Driver pauses reviewed",
    intro: "Days paused for sick drivers, cars in the garage, etc. don't count while the pause stands. Check each one (Driver days off).",
    compute: async (ctx) => {
      const seen = new Set<string>();
      const items: SmartItem[] = [];
      for (const d of await loadDrivers(ctx)) for (const p of d.pauses) {
        if (p.approval_status !== "pending" || seen.has(p.group_id)) continue;
        seen.add(p.group_id);
        items.push({ id: p.group_id, label: `${d.full_name} — ${PAUSE_REASON[p.reason] ?? p.reason}`, detail: `${day(p.start_date)}${p.end_date ? `–${day(p.end_date)}` : " onward"} · by ${ctx.profiles.find((x) => x.id === p.recorded_by)?.full_name.trim().split(/\s+/)[0] ?? "—"}` });
      }
      return { assignments: [...assign(md(ctx), items), ...assign(finance(ctx), items)], open: setOf(items) };
    },
  },
  {
    key: "pauses_check_in", priority: "normal", due: "12:00",
    link: link("/fleet/days-off", "Open Days off"),
    title: (n) => `Check on ${plural(n, "paused driver")}`, doneTitle: "Paused drivers checked",
    intro: "Open-ended pauses for more than 3 days. Call the driver (or garage): resume them in Kivu Daily as soon as they're back.",
    compute: async (ctx) => {
      const limit = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
      const items: SmartItem[] = [];
      for (const d of await loadDrivers(ctx)) for (const p of d.pauses) {
        if (p.end_date || p.approval_status === "rejected" || p.start_date > limit) continue;
        items.push({ id: p.id, label: d.full_name, detail: `${PAUSE_REASON[p.reason] ?? p.reason} since ${day(p.start_date)}${d.phone ? ` · ${d.phone}` : ""}` });
      }
      return { assignments: assign(one(ctx, "fleet_manager"), items), open: setOf(items) };
    },
  },
  {
    key: "deposits_confirm", priority: "high", due: "17:00",
    link: link("/finance/confirmations", "Open Deposit confirmations"),
    title: (n) => `Confirm ${plural(n, "driver deposit")}`, doneTitle: "Driver deposits confirmed",
    intro: "Confirm each payment once you've seen the money arrive (Deposit Confirmations), or reject it if it's a mistake.",
    compute: async (ctx) => {
      const [deposits, drivers] = await Promise.all([loadDeposits(ctx), loadDrivers(ctx)]);
      const items = deposits.filter((d) => d.status === "pending").sort((a, b) => a.paid_date.localeCompare(b.paid_date))
        .map((d) => ({ id: d.id, label: drivers.find((x) => x.id === d.driver_id)?.full_name ?? "Unknown driver", detail: `${rwf(d.amount)} · paid ${day(d.paid_date)}` }));
      return { assignments: assign(one(ctx, "deposit_confirmation"), items), open: setOf(items) };
    },
  },
  {
    key: "drivers_owing_calls", priority: "high", due: "10:00",
    link: link("/recovery", "Open This week"),
    title: (n) => `Call ${plural(n, "driver")} who owe us`, doneTitle: "Every driver has paid",
    intro: "Call each driver below and get today's payment. They tick off by themselves the moment the payment is logged.",
    compute: async (ctx) => {
      const items = (await activeStandings(ctx)).filter((r) => !r.s.isCleared || r.s.owes > 0 || r.s.weekBehind > 0)
        .sort((a, b) => b.s.owes - a.s.owes || b.s.weekBehind - a.s.weekBehind)
        .map((r) => ({ id: r.d.id, label: r.d.full_name, to: `/recovery?driver=${r.d.id}`, detail: `${r.d.phone ?? "no phone"} · ${r.s.owes > 0 ? `owes ${rwf(r.s.owes)} · ` : ""}behind ${rwf(r.s.weekBehind)}` }));
      return { assignments: assign(one(ctx, "driver_payment_followup"), items), open: setOf(items) };
    },
  },
  {
    key: "cars_off_road", priority: "high", due: "09:00",
    link: link("/recovery", "Open This week"),
    title: (n) => `Keep ${plural(n, "car")} off the road until the driver pays`, doneTitle: "Every driver is cleared to drive",
    intro: "These drivers are not cleared to drive. Each one ticks off by itself when they pay in full.",
    compute: async (ctx) => {
      const items = (await activeStandings(ctx)).filter((r) => !r.s.isCleared)
        .map((r) => ({ id: r.d.id, label: car(r.d), to: `/recovery?driver=${r.d.id}`, detail: `${r.d.full_name} · ${r.s.pausedToday ? `paused (${(PAUSE_REASON[r.s.pausedToday.reason ?? ""] ?? "").toLowerCase()}) · ` : ""}${plural(r.s.current?.daysLost ?? 0, "day")} unpaid · behind ${rwf(r.s.weekBehind)}` }));
      return { assignments: assign(one(ctx, "route_operations"), items), open: setOf(items) };
    },
  },
  {
    key: "idle_cars", priority: "normal", due: "12:00",
    link: link("/fleet/cars", "Open Cars"),
    title: (n) => `Find drivers for ${plural(n, "idle car")}`, doneTitle: "Every car has a driver",
    intro: "Cars with no driver on an active contract earn nothing for us or the owner. Swap in a Ready driver or recruit.",
    compute: async (ctx) => {
      const items = (await carsWithoutDriver(ctx)).map((v) => ({ id: v.id, label: v.plate_number }));
      return { assignments: assign(one(ctx, "route_operations"), items), open: setOf(items) };
    },
  },
  {
    key: "noninsider_followup", priority: "normal", due: "12:00",
    link: link("/fleet/branding", "Open Branding & devices"),
    title: (n) => `Contact ${plural(n, "Non-Insider driver")} who want our device or branding`, doneTitle: "Non-Insider drivers followed up",
    intro: "Agree the payment and a date, then move the car on in Branding & Devices — it ticks off here by itself.",
    compute: async (ctx) => {
      const list = await rows<{ platform_driver_id: string; device_answer: string | null; branding_answer: string | null; driver: { full_name: string; phone: string | null; car: { plate_number: string; branding_status: string | null; device_status: string | null } | null } | null }>(
        ctx.db.from("platform_outreach_status").select("platform_driver_id, device_answer, branding_answer, driver:platform_drivers(full_name, phone, car:platform_cars(plate_number, branding_status, device_status))").or("device_answer.eq.yes,branding_answer.eq.yes"));
      const waiting = (s: typeof list[number]) => (s.device_answer === "yes" && (s.driver?.car?.device_status ?? "to_contact") === "to_contact") || (s.branding_answer === "yes" && (s.driver?.car?.branding_status ?? "to_contact") === "to_contact");
      const items = list.filter(waiting).map((s) => ({
        id: s.platform_driver_id, label: s.driver?.full_name ?? "Unknown driver",
        detail: `${s.driver?.phone ?? "no phone"} · ${s.driver?.car?.plate_number ?? "no car"} · wants ${[s.device_answer === "yes" ? "device" : "", s.branding_answer === "yes" ? "branding" : ""].filter(Boolean).join(" + ")}`,
      }));
      return { assignments: assign(one(ctx, "fleet_manager"), items), open: setOf(items) };
    },
  },
  {
    key: "payments_to_check", priority: "normal", due: "11:00",
    link: link("/finance/ledger?view=waiting", "Open payments to check"),
    title: (n) => `Check and approve ${plural(n, "payment")}`, doneTitle: "Payments checked",
    intro: "Compare each one with its receipt, then approve or reject it. Payments to car owners are not here: Placide sends them to you as one list.",
    compute: async (ctx) => {
      const items = (await openTransactions(ctx)).filter((t) => t.status === "pending" && t.type !== "vehicle_owner_payment").sort((a, b) => a.transaction_date.localeCompare(b.transaction_date))
        .map((t) => ({ id: t.id, label: `${TYPE_LABEL[t.type] ?? t.type}${t.counterparty ? ` · ${t.counterparty}` : ""}`, detail: `${rwf(t.amount)} · ${day(t.transaction_date)}${daysUntilDate(t.transaction_date, ctx.today) > 0 ? " · overdue" : ""}` }));
      return { assignments: assign(one(ctx, "route_finance"), items), open: setOf(items) };
    },
  },
  {
    // Every Friday Finance enters the app commissions for the Monday-Sunday
    // week before; the task stays until each overdue week is entered.
    key: "app_commissions", priority: "normal", due: "17:00",
    link: link("/finance", "Open Finance overview"),
    title: (n) => `Enter app commissions for ${plural(n, "week")}`, doneTitle: "App commissions entered",
    intro: "The commissions collected through the app, one entry per Monday-Sunday week (Finance overview → Log app commissions). Enter 0 for a week with none.",
    compute: async (ctx) => {
      const entered = new Set((await rows<{ transaction_date: string }>(ctx.db.from("finance_transactions").select("transaction_date").eq("type", "app_commission").neq("status", "rejected"))).map((r) => r.transaction_date));
      const items: SmartItem[] = [];
      for (let w = COMMISSIONS_START; shiftDay(w, 11) <= ctx.today; w = shiftDay(w, 7)) {
        if (!entered.has(w)) items.push({ id: `commission:${w}`, label: `Week of ${day(w)} – ${day(shiftDay(w, 6))}`, detail: `due Fri ${day(shiftDay(w, 11))}` });
      }
      return { assignments: assign(one(ctx, "route_finance"), items), open: setOf(items) };
    },
  },
  {
    // Contract papers (MD, 15 Oct 2026): every driver on a car has their
    // signed and stamped contract for this contract, every ended contract
    // its termination letter.
    key: "contract_papers", priority: "high", due: "12:00",
    link: link("/call-center/papers?t=drivers", "Open the driver papers"),
    title: (n) => `Add ${plural(n, "driver paper")}`, doneTitle: "Driver papers of today added",
    intro: "Five a day until every paper is here. Drivers on a car come first. A contract must be signed and stamped; Placide confirms each paper.",
    compute: async (ctx) => {
      const docs = await rows<{ kind: string; driver_id: string | null; period_start: string | null; check_state: string | null }>(ctx.db.from("contract_documents").select("kind, driver_id, period_start, check_state").not("driver_id", "is", null));
      const items: SmartItem[] = [];
      for (const d of await loadDrivers(ctx)) {
        const need = d.contract_status === "ended" ? (d.start_date ? "driver_termination_letter" : null) : d.vehicle_id && d.start_date ? "driver_contract" : null;
        if (!need) continue;
        if (docs.some((x) => x.driver_id === d.id && x.kind === need && x.check_state !== "returned" && (!x.period_start || x.period_start === d.start_date))) continue;
        items.push({ id: `${need}:${d.id}:${d.start_date}`, label: d.full_name, detail: need === "driver_contract" ? `contract missing · ${car(d)}` : "termination letter missing" });
      }
      // The whole list would never end: five a day, chosen once each morning. Drivers on a car first.
      const who = one(ctx, "fines_tracker");
      const [now] = who ? await rows<{ smart_items: SmartItem[] | null }>(ctx.db.from("tasks").select("smart_items").eq("user_id", who).eq("date", ctx.today).eq("smart_key", "contract_papers").limit(1)) : [];
      const chosen = now ? new Set((now.smart_items ?? []).map((i) => i.id)) : null;
      items.sort((x, y) => Number(x.id.startsWith("driver_termination")) - Number(y.id.startsWith("driver_termination")) || x.label.localeCompare(y.label));
      return { assignments: assign(who, chosen ? items.filter((i) => chosen.has(i.id)) : items.slice(0, 5)), open: setOf(items) };
    },
  },
  {
    key: "owner_agreements", priority: "normal", due: "12:00",
    link: link("/finance/agreements", "Open Agreements"),
    title: (n) => `Add ${plural(n, "missing management agreement")}`, doneTitle: "Owner agreements complete",
    intro: "Owners whose car we manage without their signed and stamped management agreement on file (Finance → Agreements).",
    compute: async (ctx) => {
      const [docs, cars, owners] = await Promise.all([
        rows<{ owner_id: string | null }>(ctx.db.from("contract_documents").select("owner_id").eq("kind", "owner_management_agreement")),
        rows<{ owner_id: string | null; operation_start_date: string | null; plate_number: string }>(ctx.db.from("vehicles").select("owner_id, operation_start_date, plate_number")),
        rows<{ id: string; full_name: string }>(ctx.db.from("vehicle_owners").select("id, full_name")),
      ]);
      const items: SmartItem[] = owners
        .filter((o) => cars.some((c) => c.owner_id === o.id && c.operation_start_date) && !docs.some((x) => x.owner_id === o.id))
        .map((o) => ({ id: `agreement:${o.id}`, label: o.full_name, detail: cars.filter((c) => c.owner_id === o.id).map((c) => c.plate_number).join(", ") }));
      return { assignments: assign(one(ctx, "car_recovery"), items), open: setOf(items) };
    },
  },
  {
    // Trips added to companies (by Janviere / Call Center) wait for Finance
    // or the MD to verify them before they can be invoiced.
    key: "company_trips_verify", priority: "normal", due: "16:00",
    link: link("/trips/companies", "Open Companies to verify"),
    title: (n) => `Verify ${plural(n, "company trip")}`, doneTitle: "Company trips verified",
    intro: "Trips added to business clients that need your check before they can be invoiced (Trips → Companies → Verify).",
    compute: async (ctx) => {
      const pending = await rows<{ trip_id: number; added_at: string; client: { name: string } | null; adder: { full_name: string } | null; trip: { total_fare: number | null; rider_name: string | null } | null }>(
        ctx.db.from("business_client_trips").select("trip_id, added_at, client:business_clients(name), adder:profiles!business_client_trips_added_by_fkey(full_name), trip:platform_trips(total_fare, rider_name)").eq("status", "pending").is("invoice_id", null),
      );
      const items: SmartItem[] = pending.map((x) => ({
        id: `verify:${x.trip_id}`, label: `${x.client?.name ?? "Company"} · trip #${x.trip_id}`,
        detail: `${x.trip?.rider_name ?? "rider"} · ${x.trip?.total_fare != null ? rwf(Number(x.trip.total_fare)) : "—"} · added by ${x.adder?.full_name?.trim().split(/\s+/)[0] ?? "—"}`,
      }));
      return { assignments: [...assign(one(ctx, "route_finance"), items), ...assign(md(ctx), items)], open: setOf(items) };
    },
  },
  {
    key: "md_approvals", priority: "high", due: "10:00",
    link: mdApprovalsLink,
    title: (n) => `Approve or reject ${plural(n, "item")}`, doneTitle: "Nothing waiting for your approval",
    intro: "Checked by Finance and waiting for you.",
    compute: async (ctx) => {
      const [tx, runs, removals] = await Promise.all([
        openTransactions(ctx),
        rows<{ id: string; period: string; total_amount: number; status: string }>(ctx.db.from("payroll_runs").select("id, period, total_amount, status").eq("status", "checked")),
        rows<{ id: string; full_name: string }>(ctx.db.from("payroll_employees").select("id, full_name").eq("pending_removal", true)),
      ]);
      const items: SmartItem[] = [
        ...tx.filter((t) => t.status === "checked").map((t) => ({ id: t.id, label: `${TYPE_LABEL[t.type] ?? t.type}${t.counterparty ? ` · ${t.counterparty}` : ""}`, detail: rwf(t.amount) })),
        ...runs.map((r) => ({ id: `run:${r.id}`, label: `Payroll run ${r.period}`, detail: rwf(r.total_amount), to: "/finance/payroll" })),
        ...removals.map((r) => ({ id: `removal:${r.id}`, label: `Payroll removal: ${r.full_name}`, to: `/finance/staff?employee=${r.id}` })),
      ];
      return { assignments: assign(md(ctx), items), open: setOf(items) };
    },
  },
  {
    // Mr. Kivu's morning drafts (mr-kivu-daily), waiting for the MD on Team today.
    key: "md_kivu_drafts", priority: "normal", due: "09:00",
    link: link("/people/today", "Open Team today"),
    title: (n) => `Approve or skip ${plural(n, "task")} Mr. Kivu drafted for the team`, doneTitle: "Mr. Kivu's tasks decided",
    intro: "Mr. Kivu read this morning's numbers and drafted these. Open Team today to approve, change or skip them.",
    compute: async (ctx) => {
      const drafts = await rows<{ id: string; title: string; user_id: string }>(ctx.db.from("mr_kivu_task_drafts").select("id, title, user_id").eq("day", ctx.today).eq("status", "draft"));
      const name = (id: string) => ctx.profiles.find((p) => p.id === id)?.full_name ?? "";
      const items: SmartItem[] = drafts.map((d) => ({ id: d.id, label: d.title, detail: name(d.user_id) }));
      return { assignments: assign(md(ctx), items), open: setOf(items) };
    },
  },
  {
    key: "md_emergencies", priority: "high", due: null,
    link: link("/me/cases", "Open From Call Center"),
    title: (n) => `Acknowledge ${plural(n, "emergency", "emergencies")}`, doneTitle: "Emergencies acknowledged",
    intro: "An emergency can't be closed until you acknowledge it (From Call Center).",
    compute: async (ctx) => {
      const items = (await loadTickets(ctx)).filter((t) => t.priority === "emergency" && !t.md_acknowledged_at && t.status !== "closed")
        .map((t) => ({ id: t.id, label: `${t.reference} · ${t.caller_name}`, detail: t.situation ?? undefined, to: `/cases/${t.id}` }));
      return { assignments: assign(md(ctx), items), open: setOf(items) };
    },
  },
  {
    key: "cases_assigned", priority: "normal", due: null,
    link: casesLink,
    title: (n) => `Answer ${plural(n, "Call Center case")}`, doneTitle: "Your Call Center cases are answered",
    intro: "Callers waiting on you (From Call Center). Respond within 2 hours of assignment.",
    compute: async (ctx) => {
      const open = (await loadTickets(ctx)).filter((t) => UNRESOLVED.includes(t.status) && t.assignee_id);
      const by = new Map<string, SmartItem[]>();
      for (const t of open) {
        const late = isResponseOverdue(t) ? "no response in 2 h" : isOverdue(t) ? "overdue" : "";
        by.set(t.assignee_id!, [...(by.get(t.assignee_id!) ?? []), { id: t.id, label: `${t.reference} · ${t.caller_name}`, detail: [t.situation, late].filter(Boolean).join(" · ") || undefined, to: `/cases/${t.id}` }]);
      }
      return { assignments: [...by].map(([userId, items]) => ({ userId, items })), open: new Set(open.map((t) => t.id)) };
    },
  },
  {
    key: "it_triage", priority: "normal", due: "12:00",
    link: link("/product/inbox", "Open the IT inbox"),
    title: (n) => `Triage ${plural(n, "request")} in IT's inbox`, doneTitle: "IT inbox triaged",
    intro: "Requests and ideas sent to IT: accept as an issue, merge, park or decline (IT & Product → Inbox).",
    compute: async (ctx) => {
      const items = (await loadFlaggedStories(ctx)).filter((s) => s.status === "backlog")
        .map((s) => ({ id: s.id, label: (s.title?.trim() || "Request").slice(0, 90), detail: `from ${ctx.profiles.find((p) => p.id === s.created_by)?.full_name.trim().split(/\s+/)[0] ?? "someone"}` }));
      const heads = await rows<{ profile_id: string }>(ctx.db.from("it_members").select("profile_id").eq("role", "head"));
      return { assignments: heads.flatMap((h) => assign(h.profile_id, items)), open: setOf(items) };
    },
  },
  {
    // Standing duty, every shift (MD, 29 Nov 2026): each agent on shift keeps
    // ALL our drivers under management online, so they are the ones who get
    // the clients first, from our call center and from the app. Every agent
    // who opens a shift gets it, with the whole list (who is online, who is
    // not, and which agent calls whom). It can't be ticked by hand: it
    // completes itself once every driver is online or has a reason recorded
    // for being offline (driver_offline_reasons, on Ours On Shift), and
    // reopens when someone else drops offline.
    key: "drivers_offline", priority: "high", due: null,
    link: link("/call-center/on-shift", "Open Ours On Shift"),
    title: (n) => `Keep our drivers online: ${plural(n, "driver")} to call`, doneTitle: "Keep our drivers online: all online or explained",
    live: (left, total) => (left ? `Keep our drivers online: ${left} of ${total} offline, call them` : `Keep our drivers online: all ${total} online or explained`),
    intro: "Every shift: keep all our drivers under management online so they get the clients first, from our call center and from the app. Call each one who is offline and remind them: online = clients. If one can't be online (garage, sick…), record why on Ours On Shift. This completes itself when everyone is online or explained.",
    compute: async (ctx) => {
      const now = Date.now();
      const [roster, states, agents] = await Promise.all([
        rows<{ key: string; kind: "driver" | "freelancer"; driver_id: string | null; freelancer_id: string | null; name: string; phone: string | null; plate: string | null; vehicle_id: string | null; shift: "day" | "night"; day: string; starts_at: string; ends_at: string; blocked: string | null }>(
          ctx.db.from("driver_shift_roster").select("*").lte("starts_at", new Date(now).toISOString()).gt("ends_at", new Date(now).toISOString())),
        rows<DriverState>(ctx.db.from("platform_driver_status").select("platform_driver_id, kivu_driver_id, freelancer_id, is_online, driver_status, logged_in, last_seen_at, last_location_at, status_since, app_version, vehicle_plate").or("kivu_driver_id.not.is.null,freelancer_id.not.is.null")),
        onShiftAgents(ctx),
      ]);
      if (!agents.length) return { assignments: [], open: new Set<string>() };
      const LABEL: Record<string, string> = { garage: "car at the garage", sick: "sick or emergency", day_off: "day off agreed with Fleet", phone: "phone or app problem", accident: "accident or police", payment: "kept off: not paid", left: "not our driver any more", other: "other" };
      const why = new Map((await rows<{ roster_key: string; reason: string; note: string | null }>(
        ctx.db.from("driver_offline_reasons").select("roster_key, reason, note").in("roster_key", roster.map((r) => r.key).concat("-")))).map((x) => [x.roster_key, x]));
      const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", minute: "2-digit" });
      // A driver on both shifts appears once.
      const unique = [...new Map(roster.map((r) => [r.driver_id ?? r.key, r])).values()].sort((a, b) => a.name.localeCompare(b.name));
      const list = unique.map((r) => {
        const e = { key: r.key, kind: r.kind, driverId: r.driver_id, freelancerId: r.freelancer_id, name: r.name, phone: r.phone, plate: r.plate, vehicleId: r.vehicle_id, shift: r.shift, day: r.day, start: Date.parse(r.starts_at), end: Date.parse(r.ends_at), blocked: r.blocked };
        const s = stateOf(e, states);
        return { r, s, p: presenceOf(e, s, now) };
      });
      // The calls are shared between the agents on shift, so nobody is called twice.
      const caller = new Map<string, string>();
      // Handled = online, offline with a reason recorded for this shift, or kept off
      // for payment: Placide calls those (MD, 27 Dec 2026).
      const todo = list.filter((x) => x.p.presence !== "online" && !why.has(x.r.key) && !x.r.blocked);
      todo.forEach((x, i) => caller.set(x.r.key, agents[i % agents.length]));
      const first = (id: string) => ctx.profiles.find((p) => p.id === id)?.full_name.trim().split(/\s+/)[0] ?? "another agent";
      const itemsFor = (agent: string): SmartItem[] => list.map(({ r, s, p }) => {
        const who = caller.get(r.key) === agent ? "you call" : `${first(caller.get(r.key)!)} calls`;
        const phone = r.phone ?? "no phone";
        const unpaid = r.blocked ? " · not cleared (payment)" : "";
        const w = why.get(r.key);
        const detail = p.presence === "online" ? `online${unpaid}`
          : w ? `offline, explained: ${LABEL[w.reason] ?? w.reason}${w.note ? ` (${w.note.slice(0, 60)})` : ""}`
          : r.blocked ? "offline, kept off for payment: Placide follows it"
          : p.presence === "stale" ? `no sign of the app for ${p.minutes} min · ${phone} · ${who}${unpaid}`
          : p.presence === "not_in_app" ? `not found in the app · ${phone} · ${who}, and tell Fleet${unpaid}`
          : `offline${s?.status_since ? ` since ${clock(Math.max(Date.parse(s.status_since), Date.parse(r.starts_at)))}` : ""} · ${phone} · ${who}${unpaid}`;
        return { id: r.key, label: `${r.name} · ${r.plate ?? "no car"}`, detail };
      });
      return { assignments: agents.map((a) => ({ userId: a, items: itemsFor(a) })), open: new Set(todo.map((x) => x.r.key)) };
    },
  },
  {
    // Calls after trips (migration 20261101170000): a Non-Insider driver who
    // completed a trip and is due a call. Shared between the agents on
    // shift, only 07:00-21:00 (no calls to drivers at night).
    key: "trip_calls", priority: "high", due: null,
    link: link("/call-center/trip-calls", "Open Calls after trips"),
    title: (n) => `Call ${plural(n, "Non-Insider driver")} after their trip`, doneTitle: "Every driver called after their trip",
    intro: "Ask how the app works for them, then: branded cars with our device get more passengers (the app prioritises them) and fares are more accurate. Branding 20,000 RWF, device 120,000 RWF. Record each call in Calls after trips; a yes goes to Rodrigue.",
    compute: async (ctx) => {
      const calls = await rows<{ id: string; driver_name: string | null; driver_phone: string | null; vehicle_plate: string | null; reason: string; attempts: number; created_at: string }>(
        ctx.db.from("trip_calls").select("id, driver_name, driver_phone, vehicle_plate, reason, attempts, created_at").eq("status", "open").order("created_at"));
      const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", hour12: false }));
      const daytime = hour >= 7 && hour < 21;
      const agents = daytime ? await onShiftAgents(ctx) : [];
      const why: Record<string, string> = { first_trip: "first trip", first_call: "first call", seven_days: "7 days since last call", four_trips: "4 trips since last call", top_driver: "top 10 Non-Insider" };
      const by = new Map<string, SmartItem[]>();
      calls.forEach((c, i) => {
        if (!agents.length) return;
        const a = agents[i % agents.length];
        by.set(a, [...(by.get(a) ?? []), { id: c.id, label: `${c.driver_name ?? "Driver"} · ${c.vehicle_plate ?? "no plate"}`, detail: `${c.driver_phone ?? "no phone"} · ${why[c.reason] ?? c.reason}${c.attempts ? ` · ${c.attempts}× no answer` : ""}` }]);
      });
      return { assignments: [...by].map(([userId, items]) => ({ userId, items })), open: new Set(calls.map((c) => c.id)) };
    },
  },
  {
    // Branding sign-ups (duty branding_signups): contact the
    // ones who agreed, then finish the paid ones.
    key: "branding_signups", priority: "high", due: "12:00",
    link: link("/trips/branding", "Open Branding sign-ups"),
    title: (n) => `Follow up ${plural(n, "branding sign-up")}`, doneTitle: "Branding sign-ups followed up",
    intro: "Non-Insider drivers who said yes on a Call Center call (Trips → Branding sign-ups): call the new ones to agree the payment and a date; mark the paid ones completed once branded and the device is installed.",
    compute: async (ctx) => {
      const list = await rows<{ id: string; driver_name: string; driver_phone: string | null; vehicle_plate: string | null; status: string; wants_branding: boolean; wants_device: boolean; price: number }>(
        ctx.db.from("branding_signups").select("id, driver_name, driver_phone, vehicle_plate, status, wants_branding, wants_device, price").in("status", ["agreed", "paid"]).order("created_at"));
      const items = list.map((x) => ({
        id: `${x.id}:${x.status}`, label: `${x.driver_name} · ${x.vehicle_plate ?? "no plate"}`,
        detail: `${x.status === "agreed" ? "call to agree payment and date" : "paid: brand and install, then mark completed"} · ${[x.wants_branding && "branding", x.wants_device && "device"].filter(Boolean).join(" + ")} · ${rwf(x.price)}${x.driver_phone ? ` · ${x.driver_phone}` : ""}`,
      }));
      return { assignments: assign(one(ctx, "branding_signups"), items), open: setOf(items) };
    },
  },
  {
    key: "callbacks", priority: "high", due: null,
    link: link("/call-center/cases", "Open Calls & cases"),
    title: (n) => `Call back ${plural(n, "caller")}`, doneTitle: "Every caller called back",
    intro: "Their case is resolved — tell them, record how they felt, and close it (Calls & Tickets → Call back).",
    compute: async (ctx) => {
      const tickets = (await loadTickets(ctx)).filter((t) => t.status === "resolved").sort((a, b) => (a.resolved_at ?? "").localeCompare(b.resolved_at ?? ""));
      const agents = await onShiftAgents(ctx);
      const by = new Map<string, SmartItem[]>();
      tickets.forEach((t, i) => {
        if (!agents.length) return;
        const a = agents[i % agents.length];
        by.set(a, [...(by.get(a) ?? []), { id: t.id, label: `${t.reference} · ${t.caller_name}`, detail: t.caller_phone }]);
      });
      return { assignments: [...by].map(([userId, items]) => ({ userId, items })), open: new Set(tickets.map((t) => t.id)) };
    },
  },
];

// Daily call targets: none any more. "15 Non-Insider outreach calls a day"
// was stopped (MD, 31 Oct 2026: drivers were irritated); Non-Insiders are
// now called after their trips (trip_calls above).
const TARGET_KINDS: TargetKind[] = [];

const describe = (intro: string, items: StoredItem[]) => {
  const open = items.filter((i) => !i.done), done = items.filter((i) => i.done);
  const line = (i: StoredItem) => `• ${i.label}${i.detail ? ` — ${i.detail}` : ""}`;
  return [intro, "", ...open.slice(0, 20).map(line), ...(open.length > 20 ? [`…and ${open.length - 20} more`] : []), ...(done.length ? ["", `Done: ${done.map((i) => i.label).join(", ")}`] : [])].join("\n");
};

export async function syncSmartTasks(ctx: Ctx): Promise<{ created: number; updated: number; completed: number; errors: string[] }> {
  const out = { created: 0, updated: 0, completed: 0, errors: [] as string[] };
  const existing = await rows<TaskRow>(ctx.db.from("tasks").select("id, user_id, title, completed, auto_completed, smart_key, smart_items, smart_total, smart_done, link_path, link_label").eq("date", ctx.today).not("smart_key", "is", null));
  const now = new Date().toISOString();
  const active = new Set(ctx.profiles.filter((p) => p.is_active).map((p) => p.id));

  for (const kind of LIST_KINDS) {
    try {
      const { assignments, open } = await kind.compute(ctx);
      const mine = existing.filter((t) => t.smart_key === kind.key);
      const handled = new Set<string>();
      for (const a of assignments.filter((x) => active.has(x.userId))) {
        if (handled.has(a.userId)) continue; // one person, two duties: one task
        handled.add(a.userId);
        const ex = mine.find((t) => t.user_id === a.userId);
        if (kind.live) {
          const items = a.items.map((i) => ({ ...i, done: !open.has(i.id) }));
          const left = items.filter((i) => !i.done).length;
          const fields = { title: kind.live(left, items.length), description: describe(kind.intro, items), smart_items: items, smart_total: items.length, smart_done: items.length - left, ...linkOf(kind, items),
            completed: left === 0, auto_completed: left === 0, completed_at: left === 0 ? (ex?.completed ? undefined : now) : null };
          if (!ex) {
            const { error } = await ctx.db.from("tasks").insert({ user_id: a.userId, date: ctx.today, smart_key: kind.key, priority: kind.priority, due_time: kind.due, ...fields });
            if (error) out.errors.push(`${kind.key}: ${error.message}`); else out.created++;
          } else await writeIfChanged(ctx, ex, fields, out);
          continue;
        }
        if (!ex) {
          const items = a.items.map((i) => ({ ...i, done: false }));
          const { error } = await ctx.db.from("tasks").insert({
            user_id: a.userId, date: ctx.today, title: kind.title(items.length), description: describe(kind.intro, items),
            smart_key: kind.key, smart_items: items, smart_total: items.length, smart_done: 0, priority: kind.priority, due_time: kind.due, ...linkOf(kind, items),
          });
          if (error) out.errors.push(`${kind.key}: ${error.message}`); else out.created++;
          continue;
        }
        const prev = new Map((ex.smart_items ?? []).map((i) => [i.id, i]));
        const isNew = a.items.some((i) => !prev.has(i.id));
        for (const i of a.items) prev.set(i.id, { ...i, done: false });
        const items = [...prev.values()].map((i) => (open.has(i.id) ? i : { ...i, done: true }));
        const left = items.filter((i) => !i.done).length;
        // Reopen when new work arrives, or when it had been auto-completed.
        const completed = left === 0 ? true : ex.completed && !ex.auto_completed && !isNew;
        await writeIfChanged(ctx, ex, {
          title: left ? kind.title(left) : kind.doneTitle, description: describe(kind.intro, items), smart_items: items, ...linkOf(kind, items),
          smart_total: items.length, smart_done: items.length - left, completed,
          auto_completed: left === 0 ? true : completed && ex.auto_completed, completed_at: completed ? (ex.completed ? undefined : now) : null,
        }, out);
      }
      // People with no work left today: tick off what's resolved; finish if all done.
      // A live duty stays as it was when the person's shift ended.
      for (const ex of kind.live ? [] : mine.filter((t) => !handled.has(t.user_id))) {
        const items = (ex.smart_items ?? []).map((i) => (open.has(i.id) ? i : { ...i, done: true }));
        const left = items.filter((i) => !i.done).length;
        await writeIfChanged(ctx, ex, {
          title: left ? kind.title(left) : kind.doneTitle, description: describe(kind.intro, items), smart_items: items, ...linkOf(kind, items),
          smart_total: items.length, smart_done: items.length - left,
          completed: left === 0 ? true : ex.completed, auto_completed: left === 0 ? (ex.completed ? ex.auto_completed : true) : ex.auto_completed,
          completed_at: left === 0 && !ex.completed ? now : undefined,
        }, out);
      }
    } catch (err) {
      out.errors.push(`${kind.key}: ${err instanceof Error ? err.message : err}`);
    }
  }

  for (const kind of TARGET_KINDS) {
    try {
      for (const r of await kind.compute(ctx)) {
        if (!active.has(r.userId)) continue;
        const ex = existing.find((t) => t.smart_key === kind.key && t.user_id === r.userId);
        const done = Math.min(r.done, kind.target);
        const fields = { title: kind.title(done, kind.target), description: kind.intro, smart_total: kind.target, smart_done: done, ...linkOf(kind, []) };
        if (!ex) {
          const { error } = await ctx.db.from("tasks").insert({ user_id: r.userId, date: ctx.today, smart_key: kind.key, priority: kind.priority, due_time: kind.due, ...fields, completed: done >= kind.target, auto_completed: done >= kind.target, completed_at: done >= kind.target ? now : null });
          if (error) out.errors.push(`${kind.key}: ${error.message}`); else out.created++;
        } else {
          await writeIfChanged(ctx, ex, { ...fields, completed: done >= kind.target || ex.completed, auto_completed: done >= kind.target ? true : ex.auto_completed, completed_at: done >= kind.target && !ex.completed ? now : undefined }, out);
        }
      }
    } catch (err) {
      out.errors.push(`${kind.key}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

async function writeIfChanged(ctx: Ctx, ex: TaskRow, next: Record<string, unknown>, out: { updated: number; completed: number; errors: string[] }) {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) continue;
    const cur = (ex as unknown as Record<string, unknown>)[k];
    if (JSON.stringify(cur ?? null) !== JSON.stringify(v ?? null)) patch[k] = v;
  }
  if (!Object.keys(patch).length) return;
  if (patch.completed === true && !ex.completed) out.completed++;
  const { error } = await ctx.db.from("tasks").update(patch).eq("id", ex.id);
  if (error) out.errors.push(`${ex.smart_key}: ${error.message}`); else out.updated++;
}

// For the morning email and the 16:00 nudge.
export interface TodayTask { user_id: string; title: string; description: string | null; completed: boolean; priority: string; due_time: string | null; smart_key: string | null; smart_total: number | null; smart_done: number | null; date: string; recurring_task_id: string | null }
export function loadTodayTasks(ctx: Ctx) {
  return rows<TodayTask>(ctx.db.from("tasks").select("user_id, title, description, completed, priority, due_time, smart_key, smart_total, smart_done, date, recurring_task_id").eq("date", ctx.today));
}
