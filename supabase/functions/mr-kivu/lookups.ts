// Mr. Kivu's live lookups. Every one is read-only and runs with the
// asker's own sign-in (the Supabase client carries their token), so the
// database's row rules decide what they can see, exactly as in the app.
// The week money below is a copy of weekMoney in src/lib/recovery.ts:
// keep the two in step.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { DEFAULT_HOURS, expectedFor, onlineMinutes, type LogEntry, type RosterDriver, type ShiftHours } from "../_shared/onShift.ts";

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
// all: a system run (Mr. Kivu's morning drafts) that may see everything.
export type Ctx = { db: SupabaseClient; userId: string; today: string; all?: boolean };

export const TOOLS = [
  {
    name: "find_driver",
    description: "Look up drivers by name, phone number or car plate. Returns each match's kind (Insider = drives one of our cars; Non-Insider = on the Kivu Ride app with their own car), car, status, when they started, whether they are online in the Kivu Ride app now (since when) and how long they were online today; for people allowed to see driver money also the daily rate and and, for people allowed to see driver money, this week's numbers (what they owe now, paid this week, days paid), the balance carried in and any promise, the next payment date, the last payment ever, a pending adjustment and unpaid fines. Use it for any question about a specific driver.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "A name or part of it, a phone number, or a plate like RAH 214 C." } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "week_overview",
    description: "This Recovery week at a glance: the goal, what has come in, what drivers owe now in total, how many paid, and the drivers who owe the most. Only for people who work Recovery.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "driver_performance",
    description: "Compare the drivers on our cars over the last 7 or 30 days (default 7): time online during their own shift hours (and the share of those hours), trips done and fares, offers accepted, refused and ignored (acceptance rate), and for people who see driver money also what they paid in the period, what they owe now and fines. Use it to say who works best or worst, on these numbers.",
    input_schema: { type: "object", properties: { days: { type: "integer", description: "7 or 30" } }, additionalProperties: false },
  },
  {
    name: "staff_performance",
    description: "Compare staff over the last 7 or 30 days (default 30): tasks given and done, done on the day, carried over, reviews; Call Center cases opened and resolved, calls after trips, shifts and lateness; driver payments recorded. Administration sees everyone; others see only themselves. Use it to say who works best, on these numbers.",
    input_schema: { type: "object", properties: { days: { type: "integer", description: "7 or 30" } }, additionalProperties: false },
  },
  {
    name: "overview",
    description: "Counts across the business, for any \"how many\" question: cars (total, on the road, stopped and why, working for a company, with or without a driver, with an owner), drivers (by stage, contract and gender, on a car), the team (by department and gender), car owners, and Non-Insider drivers and cars (branded, with a device). Use it before saying you cannot count something.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "find_car",
    description: "Look up cars by plate (or part of it): make and model, whether it is working or stopped and why, its drivers, and whether it works for a company like CEVR. Leave the plate empty to list every car.",
    input_schema: { type: "object", properties: { plate: { type: "string", description: "A plate or part of it, e.g. 214 C. Empty: all cars." } }, additionalProperties: false },
  },
  {
    name: "tasks",
    description: "Tasks: today's and earlier ones not done. Without a person, the tasks of the person asking. With a person's name, that person's tasks (only Administration, or whoever may see them).",
    input_schema: { type: "object", properties: { person: { type: "string", description: "Optional: a staff member's name." } }, additionalProperties: false },
  },
  {
    name: "team",
    description: "Kivu Ride's staff: name, department, role, duties (who is in charge of what), email, and who from the Call Center is on shift now. Optionally filter by a name or department.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Optional: a name or a department like Finance." } }, additionalProperties: false },
  },
  {
    name: "find_owner",
    description: "Look up car owners by name or phone: their cars and each car's state, the weekly payout per car, and the owner payments (paid, waiting) from Kivu Ride. Owners' money is seen by Finance and Administration.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "An owner's name or phone, or one of their plates." } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "fines",
    description: "Fines list with totals: who (a driver or the company), amount, what is left to pay, date, reason, and whether Administration confirmed it. Optionally only unpaid, for one driver, or only company fines.",
    input_schema: { type: "object", properties: { driver: { type: "string", description: "Optional driver name." }, unpaid_only: { type: "boolean" }, company_only: { type: "boolean", description: "Only fines on the company (Kivu Ride)." } }, additionalProperties: false },
  },
  {
    name: "payments",
    description: "Driver payments recorded in Recovery between two dates (default: this week so far): driver, amount, date, MoMo or bank, confirmed or not, with totals. Optionally for one driver or only those not confirmed yet.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, driver: { type: "string" }, not_confirmed_only: { type: "boolean" } }, additionalProperties: false },
  },
  {
    name: "shifts",
    description: "Shifts on a day (default today): which driver or freelancer should drive which car and when, freelance cover shifts and their payment, and the Call Center agents on shift now.",
    input_schema: { type: "object", properties: { day: { type: "string", description: "YYYY-MM-DD, default today." } }, additionalProperties: false },
  },
  {
    name: "trips",
    description: "Kivu Ride trips between two dates (default today): how many by status, completed fares, trips per driver, and the latest trips. Optionally for one driver (name) or one plate.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, driver: { type: "string" }, plate: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "companies",
    description: "Company clients (like CEVR): status, billing cycle, discount, cars working for them, trips and fares this month, trips waiting to be verified, and unpaid invoices.",
    input_schema: { type: "object", properties: { company: { type: "string", description: "Optional company name." } }, additionalProperties: false },
  },
  {
    name: "non_insiders",
    description: "Non-Insider drivers (on the Kivu Ride app with their own car): find one by name, phone or plate (their car, branding and device status), plus branding and device sign-ups by status and the calls after trips made today.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Optional name, phone or plate." } }, additionalProperties: false },
  },
  {
    name: "unpaid_invoices",
    description: "Company invoices not fully paid (like CEVR's): number, company, total, paid, due date and whether overdue. Only Finance, Business and Administration can see invoices.",
    input_schema: { type: "object", properties: { company: { type: "string", description: "Optional company name to filter, e.g. CEVR." } }, additionalProperties: false },
  },
].map((t) => ({ ...t, eager_input_streaming: true }));

const day = (s: unknown) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
const clean = (s: unknown, max = 60) => String(s ?? "").replace(/[%*,()\\"'`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export async function runLookup(name: string, input: Json, ctx: Ctx): Promise<Json> {
  switch (name) {
    case "find_driver": {
      const q = clean(input?.query);
      if (q.length < 2) return { error: "Give at least 2 letters of a name, a phone number or a plate." };
      return await findDriver(q, ctx);
    }
    case "week_overview": return await weekOverview(ctx);
    case "overview": return await overview(ctx);
    case "driver_performance": return await driverPerformance(input?.days === 30 ? 30 : 7, ctx);
    case "staff_performance": return await staffPerformance(input?.days === 7 ? 7 : 30, ctx);
    case "find_car": return await findCar(clean(input?.plate ?? "", 20), ctx);
    case "tasks": return await tasks(clean(input?.person ?? "", 40), ctx);
    case "team": return await team(clean(input?.query ?? "", 40), ctx);
    case "find_owner": {
      const q = clean(input?.query);
      if (q.length < 2) return { error: "Give at least 2 letters of the owner's name, a phone or a plate." };
      return await findOwner(q, ctx);
    }
    case "fines": return await finesList(input, ctx);
    case "payments": return await paymentsList(input, ctx);
    case "shifts": return await shifts(day(input?.day) ?? ctx.today, ctx);
    case "trips": return await trips(input, ctx);
    case "companies": return await companies(clean(input?.company ?? "", 40), ctx);
    case "non_insiders": return await nonInsiders(clean(input?.query ?? ""), ctx);
    case "unpaid_invoices": return await unpaidInvoices(clean(input?.company ?? "", 40), ctx);
    default: return { error: `No lookup called ${name}.` };
  }
}

// ------------------------------------------------------------ dates
const shiftDay = (d: string, n: number) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const kigaliToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date());
const sundayOf = (d: string) => shiftDay(d, -new Date(`${d}T12:00:00Z`).getUTCDay());

// ------------------------------------------------------------ week money (copy of src/lib/recovery.ts weekMoney)
type DW = { week_start: string; daily_rate: number; carried: number; joined_on: string | null; left_on: string | null; adjustment?: number | null };
type Pay = { amount: number; covers?: string | null };
type Note = { day: string; kind: string; charged: boolean };
function weekMoney(dw: DW, payments: Pay[], notes: Note[], today: string) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(dw.week_start, i));
  const rate = Number(dw.daily_rate);
  const paid = payments.reduce((s, p) => s + Number(p.amount), 0);
  const paidBalance = payments.filter((p) => p.covers === "balance").reduce((s, p) => s + Number(p.amount), 0);
  const carried = Number(dw.carried);
  const adjustment = Number(dw.adjustment ?? 0);
  let pool = paid - paidBalance + Math.max(paidBalance - Math.max(carried, 0), 0) + Math.max(-carried, 0);
  let expected = 0, expectedToDate = 0, daysPaid = 0, daysDue = 0;
  const unpaidDays: string[] = [];
  for (const day of days) {
    const note = notes.find((n) => n.day === day) ?? null;
    const active = (!dw.joined_on || day >= dw.joined_on) && (!dw.left_on || day <= dw.left_on);
    if (!active) continue;
    if (note?.kind === "counted") { daysPaid++; continue; }
    if (note && !note.charged) continue;
    expected += rate; daysDue++;
    if (day < today) expectedToDate += rate;
    const got = Math.min(pool, rate);
    pool -= got;
    if (got >= rate && rate > 0) daysPaid++;
    else if (day < today) unpaidDays.push(day);
  }
  return { owesNow: carried + expectedToDate - paid + adjustment, closing: carried + expected - paid + adjustment, paid, expected, daysPaid, daysDue, unpaidDays };
}

export async function canSeeMoney(ctx: Ctx): Promise<boolean> {
  if (ctx.all) return true;
  const { data } = await ctx.db.rpc("driver_money_viewer");
  return data === true;
}

// ------------------------------------------------------------ drivers

// Insider drivers: the drivers on the cars we manage (Fleet). People who
// can't see driver money (the Call Center) can't read the drivers or
// vehicles tables; call_center_our_drivers() gives them every Insider
// driver with the car, start date and status, and no money at all.
const MONEY_IS_ADMIN = "Driver money (deposits, daily payments, balances, fines) is administrative: Recovery and Administration handle it. Don't share or guess it.";
async function insiders(ctx: Ctx): Promise<Json[]> {
  const { data } = await ctx.db.rpc("call_center_our_drivers");
  return ((data ?? []) as Json[]).map((d) => ({
    ...d, full_name: d.name, vehicle_id: d.plate, start_date: d.started, contract_status: "active", shift: "full", rest_day: null, pauses: [],
    car_name: [d.make, d.model, d.color, d.year].filter(Boolean).join(" "),
  }));
}
const matchesQuery = (d: Json, q: string) => {
  const s = q.toLowerCase(), digits = q.replace(/\D/g, "");
  const name = String(d.full_name ?? "").toLowerCase();
  return name.includes(s) || s.split(" ").filter((w) => w.length >= 3).some((w) => name.includes(w))
    || String(d.plate ?? "").toLowerCase().replace(/\s/g, "").includes(s.replace(/\s/g, ""))
    || (digits.length >= 4 && [d.phone, d.phone_alt].some((p) => String(p ?? "").replace(/\D/g, "").includes(digits.slice(-9))));
};
async function appNow(ctx: Ctx, ids: string[]) {
  const { db, today } = ctx;
  const { data: appRows } = ids.length ? await db.from("platform_driver_status").select("platform_driver_id, kivu_driver_id, is_online, driver_status, status_since").in("kivu_driver_id", ids) : { data: [] };
  const pids = (appRows ?? []).map((r) => r.platform_driver_id);
  const midnight = Date.parse(`${today}T00:00:00+02:00`), nowMs = Date.now();
  const week = shiftDay(today, -6);
  const [{ data: logRows }, { data: trips }] = pids.length ? await Promise.all([
    db.from("driver_online_log").select("platform_driver_id, is_online, at").in("platform_driver_id", pids).gte("at", new Date(midnight - 86400000).toISOString()).order("at").limit(5000),
    db.from("platform_trips").select("platform_driver_id, created_at").in("platform_driver_id", pids).eq("status", "completed").gte("created_at", `${week}T00:00:00+02:00`).limit(5000),
  ]) : [{ data: [] }, { data: [] }];
  const hm = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}`);
  return (driverId: string): Json => {
    const mine = (appRows ?? []).filter((r) => r.kivu_driver_id === driverId);
    if (!mine.length) return { app: "Not linked to a Kivu Ride app account (Fleet can link it)." };
    const on = mine.find((r) => r.is_online) ?? mine[0];
    const forMin = Math.max(0, Math.round((nowMs - Date.parse(on.status_since)) / 60000));
    const todayMin = Math.max(0, ...mine.map((r) => onlineMinutes(r.platform_driver_id, (logRows ?? []) as LogEntry[], !!r.is_online, midnight, nowMs)));
    const ids2 = new Set(mine.map((r) => r.platform_driver_id));
    const t = (trips ?? []).filter((x) => ids2.has(x.platform_driver_id));
    return {
      online_now: !!on.is_online, app_status: on.driver_status ?? (on.is_online ? "online" : "offline"), [on.is_online ? "online_for" : "offline_for"]: hm(forMin), online_today: hm(todayMin),
      trips_today: t.filter((x) => Date.parse(x.created_at) >= midnight).length, trips_last_7_days: t.length,
    };
  };
}
async function findInsiderNoMoney(q: string, ctx: Ctx): Promise<Json> {
  const all = await insiders(ctx);
  const found = all.filter((d) => matchesQuery(d, q)).slice(0, 6);
  if (!found.length) {
    const ni = (await nonInsiders(q, ctx)) as Json;
    const list = (ni.matches ?? []) as Json[];
    if (list.length) return { matches: [], non_insiders: list.map((x) => ({ kind: "Non-Insider: on the Kivu Ride app with their own car, not one of our cars", ...x })) };
    return { matches: [], note: `No Insider (our cars) or Non-Insider driver matching "${q}".` };
  }
  const app = await appNow(ctx, found.map((d) => d.id));
  return {
    today: ctx.today,
    matches: found.map((d) => ({
      kind: "Insider: drives one of our cars (under management in Fleet)", name: d.full_name, gender: d.gender ?? "not recorded", phone: d.phone, other_phone: d.phone_alt || undefined,
      car: { plate: d.plate, car: d.car_name }, started: d.start_date ?? "not recorded",
      status: d.on_hold ? "on hold (approved days off)" : d.not_cleared ? "not cleared to drive right now (an administrative matter: Recovery knows why)" : "active",
      ...app(d.id),
    })),
    money: MONEY_IS_ADMIN,
  };
}
async function findDriver(q: string, ctx: Ctx): Promise<Json> {
  if (!(await canSeeMoney(ctx))) return await findInsiderNoMoney(q, ctx);
  const { db, today } = ctx;
  const cols = "id, full_name, gender, phone, phone_alt, stage, contract_status, vehicle_id, model, rate_history, start_date";
  const digits = q.replace(/\D/g, "");
  const found = new Map<string, Json>();
  const add = (rows: Json[] | null) => (rows ?? []).forEach((r) => found.set(r.id, r));
  add((await db.from("drivers").select(cols).ilike("full_name", `%${q}%`).limit(6)).data);
  if (!found.size) for (const w of q.split(" ").filter((w) => w.length >= 3)) add((await db.from("drivers").select(cols).ilike("full_name", `%${w}%`).limit(6)).data);
  if (digits.length >= 4) add((await db.from("drivers").select(cols).or(`phone.ilike.%${digits.slice(-9)}%,phone_alt.ilike.%${digits.slice(-9)}%`).limit(6)).data);
  const { data: cars } = await db.from("vehicles").select("id, plate_number").ilike("plate_number", `%${q.replace(/\s/g, "%")}%`).limit(4);
  if (cars?.length) add((await db.from("drivers").select(cols).in("vehicle_id", cars.map((c) => c.id)).limit(6)).data);
  const drivers = [...found.values()].slice(0, 6);
  if (!drivers.length) {
    // Not one of ours: maybe a Non-Insider (own car on the app).
    const ni = (await nonInsiders(q, ctx)) as Json;
    const list = (ni.matches ?? ni.drivers ?? []) as Json[];
    if (Array.isArray(list) && list.length) return { matches: [], non_insiders: list.map((x) => ({ kind: "Non-Insider: on the Kivu Ride app with their own car, not one of our cars", ...x })) };
    return { matches: [], note: `No driver matching "${q}", under management or Non-Insider.` };
  }

  const ids = drivers.map((d) => d.id);
  const carIds = [...new Set(drivers.map((d) => d.vehicle_id).filter(Boolean))];
  const { data: carRows } = carIds.length ? await db.from("vehicles").select("id, plate_number").in("id", carIds) : { data: [] };
  const plateOf = new Map((carRows ?? []).map((c) => [c.id, c.plate_number]));
  const money = await canSeeMoney(ctx);
  const week = sundayOf(today);

  // Online in the Kivu Ride app now, and how long today (Kigali day).
  const { data: appRows } = await db.from("platform_driver_status").select("platform_driver_id, kivu_driver_id, is_online, driver_status, status_since, last_seen_at").in("kivu_driver_id", ids);
  const pids = (appRows ?? []).map((r) => r.platform_driver_id);
  const midnight = Date.parse(`${today}T00:00:00+02:00`);
  const { data: logRows } = pids.length ? await db.from("driver_online_log").select("platform_driver_id, is_online, at").in("platform_driver_id", pids).gte("at", new Date(midnight - 86400000).toISOString()).order("at").limit(5000) : { data: [] };
  const nowMs = Date.now();
  const hm = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}`);
  const appOf = (driverId: string): Json => {
    const mine = (appRows ?? []).filter((r) => r.kivu_driver_id === driverId);
    if (!mine.length) return { app: "Not linked to a Kivu Ride app account (Fleet can link it)." };
    const on = mine.find((r) => r.is_online) ?? mine[0];
    const forMin = Math.max(0, Math.round((nowMs - Date.parse(on.status_since)) / 60000));
    const todayMin = Math.max(0, ...mine.map((r) => onlineMinutes(r.platform_driver_id, (logRows ?? []) as LogEntry[], !!r.is_online, midnight, nowMs)));
    return { online_now: !!on.is_online, app_status: on.driver_status ?? (on.is_online ? "online" : "offline"), [on.is_online ? "online_for" : "offline_for"]: hm(forMin), online_today: hm(todayMin) };
  };

  let rows: Json[] = [], pays: Json[] = [], notes: Json[] = [], lastPays: Json[] = [], fines: Json[] = [], finePays: Json[] = [], pendingAdj: Json[] = [];
  if (money) {
    const we = shiftDay(week, 6);
    [rows, pays, notes, lastPays, fines, pendingAdj] = await Promise.all([
      db.from("recovery_driver_weeks").select("*").eq("week_start", week).in("driver_id", ids).then((r) => r.data ?? []),
      db.from("driver_deposits").select("driver_id, amount, paid_date, payment_method, status, covers").in("driver_id", ids).gte("paid_date", week).lte("paid_date", we).then((r) => r.data ?? []),
      db.from("recovery_day_notes").select("driver_id, day, kind, reason, charged").in("driver_id", ids).gte("day", week).lte("day", we).then((r) => r.data ?? []),
      db.from("driver_deposits").select("driver_id, amount, paid_date, payment_method, status").in("driver_id", ids).order("paid_date", { ascending: false }).order("created_at", { ascending: false }).limit(60).then((r) => r.data ?? []),
      db.from("driver_fines").select("id, driver_id, amount, fine_date, reason, kind").in("driver_id", ids).then((r) => r.data ?? []),
      db.from("recovery_adjustments").select("driver_id, status, changes, before, reason").in("driver_id", ids).eq("status", "pending").then((r) => r.data ?? []),
    ]);
    if (fines.length) finePays = (await db.from("driver_fine_payments").select("fine_id, amount").in("fine_id", fines.map((f) => f.id))).data ?? [];
  }

  const matches = drivers.map((d) => {
    const rate = Number(d.rate_history?.[d.rate_history.length - 1]?.daily ?? 0) || null;
    const kind = d.contract_status === "ended" ? "Former driver (contract ended)" : d.vehicle_id ? "Insider: drives one of our cars (under management in Fleet)" : "Our driver, but no car assigned right now (not driving for us)";
    const out: Json = {
      kind, name: d.full_name, gender: d.gender ?? "not recorded", phone: d.phone, other_phone: d.phone_alt || undefined, stage: d.stage, contract: d.contract_status,
      car: plateOf.get(d.vehicle_id) ?? null, model: d.model, started: d.start_date, ...appOf(d.id),
    };
    if (!money) { out.money = "This person cannot see driver money, rates included (only Recovery, Fleet, Finance, IT, the Call Center and Administration can)."; return out; }
    out.daily_rate = rate;
    const dw = rows.find((r) => r.driver_id === d.id);
    const myPays = pays.filter((p) => p.driver_id === d.id);
    if (dw) {
      const m = weekMoney(dw as DW, myPays as Pay[], notes.filter((n) => n.driver_id === d.id) as Note[], today);
      out.this_week = {
        week_from: week, car_this_week: dw.plate, daily_rate: Number(dw.daily_rate),
        owes_now: Math.round(m.owesNow), owes_now_means: m.owesNow > 0 ? "owes Kivu Ride (today not counted until it ends)" : m.owesNow < 0 ? "paid ahead (credit)" : "up to date",
        paid_this_week: m.paid, days_paid: `${m.daysPaid} of ${m.daysDue}`, unpaid_days_before_today: m.unpaidDays,
        carried_in: Number(dw.carried), carried_promised_by: dw.carried_promise ?? undefined,
        approved_adjustment: Number(dw.adjustment ?? 0) || undefined, next_payment_on: dw.next_payment_on ?? undefined,
        stopped_on: dw.left_on ?? undefined, stop_reason: dw.left_reason ?? undefined,
        payments_not_confirmed_yet: myPays.filter((p) => p.status !== "confirmed").length || undefined,
      };
    } else out.this_week = "Not in this Recovery week.";
    const last = lastPays.find((p) => p.driver_id === d.id);
    out.last_payment = last ? { amount: Number(last.amount), on: last.paid_date, by: last.payment_method, confirmed: last.status === "confirmed" } : null;
    const adj = pendingAdj.filter((a) => a.driver_id === d.id);
    if (adj.length) out.adjustment_waiting_for_md = adj.map((a) => ({ changes: a.changes, before: a.before, reason: a.reason }));
    const unpaid = fines.filter((f) => f.driver_id === d.id).map((f) => {
      const left = Number(f.amount) - finePays.filter((p) => p.fine_id === f.id).reduce((s, p) => s + Number(p.amount), 0);
      return { amount: Number(f.amount), left, on: f.fine_date, reason: f.reason ?? f.kind };
    }).filter((f) => f.left > 0);
    out.unpaid_fines = unpaid.length ? { total_left: unpaid.reduce((s, f) => s + f.left, 0), fines: unpaid } : "none";
    return out;
  });
  return { today, matches, more: found.size > 6 ? "More drivers match: ask for a fuller name." : undefined };
}

// ------------------------------------------------------------ the week
async function weekOverview(ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  if (!(await canSeeMoney(ctx))) return { error: "This person does not work Recovery, so they cannot see the week's money." };
  const week = sundayOf(today);
  const we = shiftDay(week, 6);
  const [{ data: wk }, { data: rows }, { data: pays }, { data: notes }] = await Promise.all([
    db.from("recovery_weeks").select("status, goal, goal_cars, company_goal").eq("week_start", week).maybeSingle(),
    db.from("recovery_driver_weeks").select("*").eq("week_start", week),
    db.from("driver_deposits").select("driver_id, amount, covers, status").gte("paid_date", week).lte("paid_date", we),
    db.from("recovery_day_notes").select("driver_id, day, kind, charged").gte("day", week).lte("day", we),
  ]);
  if (!wk) return { week_from: week, note: "This week has not been opened yet. It is opened on Open & close weeks." };
  const ids = (rows ?? []).map((r) => r.driver_id);
  const { data: names } = ids.length ? await db.from("drivers").select("id, full_name").in("id", ids) : { data: [] };
  const nameOf = new Map((names ?? []).map((n) => [n.id, n.full_name]));
  const lines = (rows ?? []).map((dw) => ({ dw, m: weekMoney(dw as DW, (pays ?? []).filter((p) => p.driver_id === dw.driver_id) as Pay[], (notes ?? []).filter((n) => n.driver_id === dw.driver_id) as Note[], today) }));
  const owing = lines.filter((l) => l.m.owesNow > 0).sort((a, b) => b.m.owesNow - a.m.owesNow);
  return {
    week_from: week, week_to: we, status: wk.status, today,
    goal: Number(wk.goal ?? 0), goal_cars: wk.goal_cars, company_cars_goal: Number(wk.company_goal ?? 0) || undefined,
    collected_so_far: (pays ?? []).reduce((s, p) => s + Number(p.amount), 0),
    payments_not_confirmed_yet: (pays ?? []).filter((p) => p.status !== "confirmed").length,
    drivers: lines.length, drivers_owing: owing.length, owed_now_total: owing.reduce((s, l) => s + Math.round(l.m.owesNow), 0),
    drivers_up_to_date: lines.filter((l) => l.m.owesNow <= 0).length,
    owe_the_most: owing.slice(0, 10).map((l) => ({ name: nameOf.get(l.dw.driver_id) ?? "Driver", car: l.dw.plate, owes_now: Math.round(l.m.owesNow), unpaid_days: l.m.unpaidDays.length })),
    note: "Owed now counts the days before today; today can still be paid until it ends.",
  };
}

// ------------------------------------------------------------ cars
async function findCar(q: string, ctx: Ctx): Promise<Json> {
  if (!(await canSeeMoney(ctx))) {
    const s = q.toLowerCase().replace(/\s/g, "");
    const all = (await insiders(ctx)).filter((d) => !s || String(d.plate).toLowerCase().replace(/\s/g, "").includes(s));
    if (!all.length) return { matches: [], note: q ? `None of our cars with a driver has a plate like "${q}".` : "No Insider cars found." };
    const app = await appNow(ctx, all.map((d) => d.id));
    return { matches: all.slice(0, 12).map((d) => ({ plate: d.plate, car: d.car_name, kind: "One of our cars (Insider)", driver: { name: d.full_name, phone: d.phone, started: d.start_date, ...app(d.id) } })), money: MONEY_IS_ADMIN };
  }
  const { db } = ctx;
  const { data: cars } = await db.from("vehicles").select("id, plate_number, make, model, color, year, idle_reason, idle_note, idle_since, company_client_id, company_since, operation_start_date").ilike("plate_number", `%${q.replace(/\s/g, "%")}%`).order("plate_number").limit(q ? 8 : 80);
  if (!cars?.length) return { matches: [], note: q ? `No car with a plate like "${q}" that this person can see.` : "No cars that this person can see." };
  const ids = cars.map((c) => c.id);
  const clientIds = [...new Set(cars.map((c) => c.company_client_id).filter(Boolean))];
  const [{ data: drivers }, { data: clients }] = await Promise.all([
    db.from("drivers").select("full_name, phone, vehicle_id, contract_status, stage").in("vehicle_id", ids),
    clientIds.length ? db.from("business_clients").select("id, name").in("id", clientIds) : Promise.resolve({ data: [] as Json[] }),
  ]);
  return {
    matches: cars.map((c) => ({
      plate: c.plate_number, car: [c.make, c.model, c.color, c.year].filter(Boolean).join(" "),
      state: c.idle_reason ? { stopped: c.idle_reason, note: c.idle_note ?? undefined, since: c.idle_since ?? undefined } : "working",
      works_for_company: c.company_client_id ? { company: (clients ?? []).find((x) => x.id === c.company_client_id)?.name ?? "a company", since: c.company_since ?? undefined } : undefined,
      drivers: (drivers ?? []).filter((d) => d.vehicle_id === c.id).map((d) => ({ name: d.full_name, phone: d.phone, contract: d.contract_status, stage: d.stage })),
      working_since: c.operation_start_date ?? undefined,
    })),
  };
}

// ------------------------------------------------------------ tasks and invoices
async function tasks(person: string, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  let userId = ctx.userId, who = "you";
  if (person) {
    const { data: p } = await db.from("profiles").select("id, full_name").ilike("full_name", `%${person}%`).limit(2);
    if (!p?.length) return { error: `No staff member called "${person}".` };
    if (p.length > 1) return { error: `Several people match "${person}": ${p.map((x) => x.full_name).join(", ")}. Ask which one.` };
    userId = p[0].id; who = p[0].full_name;
  }
  const [{ data: todays }, { data: late }] = await Promise.all([
    db.from("tasks").select("title, completed, priority, due_time, smart_total, smart_done").eq("user_id", userId).eq("date", today).order("created_at"),
    db.from("tasks").select("title, date, priority").eq("user_id", userId).eq("completed", false).lt("date", today).order("date", { ascending: false }).limit(15),
  ]);
  if (person && !todays?.length && !late?.length) return { whose: who, note: "No tasks that the person asking can see (people see only their own tasks; Administration sees everyone's)." };
  return {
    whose: who, today,
    today_tasks: (todays ?? []).map((t) => ({ title: t.title, done: t.completed, priority: t.priority ?? undefined, due: t.due_time ?? undefined, progress: t.smart_total ? `${t.smart_done ?? 0} of ${t.smart_total}` : undefined })),
    earlier_not_done: (late ?? []).map((t) => ({ title: t.title, from: t.date, priority: t.priority ?? undefined })),
  };
}

async function unpaidInvoices(company: string, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  const { data, error } = await db.from("business_invoices").select("number, total, amount_paid, due_date, issue_date, status, discount_amount, client:business_clients(name)").in("status", ["issued", "part_paid"]).order("due_date");
  if (error) return { error: "Could not read invoices." };
  const list = (data ?? []).filter((i: Json) => !company || String(i.client?.name ?? "").toLowerCase().includes(company.toLowerCase()));
  if (!list.length) return { invoices: [], note: "No unpaid invoices that this person can see (only Finance, Business and Administration see invoices)." };
  return {
    today,
    total_due: list.reduce((s: number, i: Json) => s + Number(i.total) - Number(i.amount_paid), 0),
    invoices: list.map((i: Json) => ({ number: i.number, company: i.client?.name, issued: i.issue_date, total: Number(i.total), paid: Number(i.amount_paid), due: Number(i.total) - Number(i.amount_paid), due_by: i.due_date, overdue: i.due_date < today })),
  };
}

// ------------------------------------------------------------ team
async function team(q: string, ctx: Ctx): Promise<Json> {
  const { db } = ctx;
  const [{ data: people }, { data: depts }, { data: duties }, { data: onShift }] = await Promise.all([
    db.from("profiles").select("id, full_name, gender, email, role, department_id, responsibility_label").eq("is_active", true).is("terminated_at", null).order("full_name"),
    db.from("departments").select("id, name"),
    db.from("responsibilities").select("label, profile_id"),
    db.from("call_center_shifts").select("agent_id, station, slot, started_at").is("ended_at", null),
  ]);
  const dept = new Map((depts ?? []).map((d) => [d.id, d.name]));
  let list = (people ?? []).map((p) => ({
    name: p.full_name, department: p.role === "managing_director" ? "Managing Director" : dept.get(p.department_id) ?? null,
    job: p.responsibility_label ?? undefined, email: p.email, gender: p.gender ?? "not recorded",
    in_charge_of: (duties ?? []).filter((d) => d.profile_id === p.id).map((d) => d.label),
    on_call_center_shift_now: (onShift ?? []).some((s) => s.agent_id === p.id) || undefined,
  }));
  if (q) list = list.filter((p) => `${p.name} ${p.department ?? ""} ${p.job ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return { people: list, count: list.length };
}

// ------------------------------------------------------------ owners
async function findOwner(q: string, ctx: Ctx): Promise<Json> {
  const { db } = ctx;
  const cols = "id, full_name, phone, email, owner_type, payment_day, bank_name, account_number";
  const found = new Map<string, Json>();
  const add = (rows: Json[] | null) => (rows ?? []).forEach((r) => found.set(r.id, r));
  add((await db.from("vehicle_owners").select(cols).ilike("full_name", `%${q}%`).limit(5)).data);
  const digits = q.replace(/\D/g, "");
  if (digits.length >= 4) add((await db.from("vehicle_owners").select(cols).ilike("phone", `%${digits.slice(-9)}%`).limit(5)).data);
  const { data: byPlate } = await db.from("vehicles").select("owner_id").ilike("plate_number", `%${q.replace(/\s/g, "%")}%`).not("owner_id", "is", null).limit(5);
  if (byPlate?.length) add((await db.from("vehicle_owners").select(cols).in("id", byPlate.map((v) => v.owner_id)).limit(5)).data);
  const owners = [...found.values()].slice(0, 5);
  if (!owners.length) return { matches: [], note: `No car owner matching "${q}" that this person can see (owners are seen by Finance, Fleet and Administration).` };
  const { data: cars } = await db.from("vehicles").select("id, owner_id, plate_number, idle_reason, weekly_owner_payout_amount, monthly_management_fee_amount, operation_start_date").in("owner_id", owners.map((o) => o.id));
  const carIds = (cars ?? []).map((c) => c.id);
  const { data: pays } = carIds.length ? await db.from("finance_transactions").select("linked_vehicle_id, amount, transaction_date, status").eq("type", "vehicle_owner_payment").in("linked_vehicle_id", carIds).neq("status", "rejected").order("transaction_date", { ascending: false }).limit(200) : { data: [] };
  return {
    matches: owners.map((o) => {
      const mine = (cars ?? []).filter((c) => c.owner_id === o.id);
      const p = (pays ?? []).filter((x) => mine.some((c) => c.id === x.linked_vehicle_id));
      const plate = (id: string) => mine.find((c) => c.id === id)?.plate_number;
      return {
        name: o.full_name, phone: o.phone, email: o.email ?? undefined, type: o.owner_type ?? undefined, paid_on: o.payment_day ?? undefined,
        bank: o.bank_name ? `${o.bank_name}${o.account_number ? ` ••• ${String(o.account_number).slice(-4)}` : ""}` : undefined,
        cars: mine.map((c) => ({ plate: c.plate_number, state: c.idle_reason ? `stopped: ${c.idle_reason}` : "working", weekly_payout: Number(c.weekly_owner_payout_amount ?? 0) || undefined, monthly_fee: Number(c.monthly_management_fee_amount ?? 0) || undefined, since: c.operation_start_date ?? undefined })),
        total_paid: p.filter((x) => x.status === "posted").reduce((s, x) => s + Number(x.amount), 0),
        waiting_to_be_paid: p.filter((x) => x.status !== "posted").map((x) => ({ car: plate(x.linked_vehicle_id), amount: Number(x.amount), for: x.transaction_date, status: x.status })),
        last_payments: p.filter((x) => x.status === "posted").slice(0, 5).map((x) => ({ car: plate(x.linked_vehicle_id), amount: Number(x.amount), on: x.transaction_date })),
      };
    }),
  };
}

// ------------------------------------------------------------ fines and payments
async function driverIds(db: Ctx["db"], name: string): Promise<{ ids: string[]; names: Map<string, string> } | null> {
  const { data } = await db.from("drivers").select("id, full_name").ilike("full_name", `%${name}%`).limit(10);
  if (!data?.length) return null;
  return { ids: data.map((d) => d.id), names: new Map(data.map((d) => [d.id, d.full_name])) };
}

async function finesList(input: Json, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  if (!(await canSeeMoney(ctx))) return { error: "This person cannot see fines (Recovery, Fleet, Finance, IT, the Call Center and Administration can)." };
  let qy = db.from("driver_fines").select("id, driver_id, amount, fine_date, reason, kind, status, charged_to").order("fine_date", { ascending: false }).limit(300);
  const name = clean(input?.driver ?? "", 40);
  if (name) { const d = await driverIds(db, name); if (!d) return { error: `No driver called "${name}".` }; qy = qy.in("driver_id", d.ids); }
  if (input?.company_only === true) qy = qy.eq("charged_to", "company");
  const { data: fines } = await qy;
  const ids = (fines ?? []).map((f) => f.id);
  const { data: fp } = ids.length ? await db.from("driver_fine_payments").select("fine_id, amount").in("fine_id", ids) : { data: [] };
  const dIds = [...new Set((fines ?? []).map((f) => f.driver_id).filter(Boolean))];
  const { data: dn } = dIds.length ? await db.from("drivers").select("id, full_name").in("id", dIds) : { data: [] };
  const nameOf = new Map((dn ?? []).map((d) => [d.id, d.full_name]));
  let list = (fines ?? []).map((f) => {
    const left = Number(f.amount) - (fp ?? []).filter((p) => p.fine_id === f.id).reduce((s, p) => s + Number(p.amount), 0);
    return { who: f.charged_to === "company" ? "Kivu Ride (company)" : nameOf.get(f.driver_id) ?? "Driver", amount: Number(f.amount), left: Math.max(left, 0), on: f.fine_date, reason: f.reason ?? f.kind ?? undefined, confirmed_by_md: f.status === "confirmed" };
  });
  if (input?.unpaid_only === true) list = list.filter((f) => f.left > 0);
  return { today, count: list.length, total: list.reduce((s, f) => s + f.amount, 0), total_left: list.reduce((s, f) => s + f.left, 0), fines: list.slice(0, 40), more: list.length > 40 ? `${list.length - 40} more not listed` : undefined };
}

async function paymentsList(input: Json, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  if (!(await canSeeMoney(ctx))) return { error: "This person cannot see driver payments (Recovery, Fleet, Finance, IT, the Call Center and Administration can)." };
  const from = day(input?.from) ?? sundayOf(today), to = day(input?.to) ?? today;
  let qy = db.from("driver_deposits").select("driver_id, amount, paid_date, payment_method, bank_name, status, covers, created_at").gte("paid_date", from).lte("paid_date", to).order("paid_date", { ascending: false }).order("created_at", { ascending: false }).limit(500);
  const name = clean(input?.driver ?? "", 40);
  if (name) { const d = await driverIds(db, name); if (!d) return { error: `No driver called "${name}".` }; qy = qy.in("driver_id", d.ids); }
  if (input?.not_confirmed_only === true) qy = qy.neq("status", "confirmed");
  const { data } = await qy;
  const dIds = [...new Set((data ?? []).map((p) => p.driver_id))];
  const { data: dn } = dIds.length ? await db.from("drivers").select("id, full_name").in("id", dIds) : { data: [] };
  const nameOf = new Map((dn ?? []).map((d) => [d.id, d.full_name]));
  const list = (data ?? []).map((p) => ({ driver: nameOf.get(p.driver_id) ?? "Driver", amount: Number(p.amount), on: p.paid_date, by: p.payment_method === "bank" ? `bank${p.bank_name ? ` (${p.bank_name})` : ""}` : p.payment_method, confirmed: p.status === "confirmed", pays: p.covers === "balance" ? "old balance" : undefined }));
  const sum = (xs: typeof list) => xs.reduce((s, p) => s + p.amount, 0);
  return {
    from, to, count: list.length, total: sum(list), momo: sum(list.filter((p) => p.by === "momo")), bank: sum(list.filter((p) => String(p.by).startsWith("bank"))),
    not_confirmed: list.filter((p) => !p.confirmed).length, payments: list.slice(0, 40), more: list.length > 40 ? `${list.length - 40} more not listed` : undefined,
  };
}

// ------------------------------------------------------------ shifts
async function shifts(d: string, ctx: Ctx): Promise<Json> {
  const { db } = ctx;
  const [{ data: roster }, { data: free }, { data: cc }] = await Promise.all([
    db.from("driver_shift_roster").select("kind, name, phone, plate, shift, starts_at, ends_at, blocked").eq("day", d).order("plate"),
    db.from("freelance_shifts").select("vehicle_id, shift, freelancer_id, target, paid_amount, status").eq("day", d),
    db.from("call_center_shifts").select("agent_id, station, slot, started_at, ended_at, status").gte("started_at", `${d}T00:00:00+02:00`).lte("started_at", `${d}T23:59:59+02:00`),
  ]);
  const agentIds = [...new Set((cc ?? []).map((s) => s.agent_id))];
  const { data: agents } = agentIds.length ? await db.from("profiles").select("id, full_name").in("id", agentIds) : { data: [] };
  const hm = (t: string | null) => t ? new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", minute: "2-digit" }).format(new Date(t)) : undefined;
  return {
    day: d,
    driving: (roster ?? []).map((r) => ({ who: r.name, as: r.kind, phone: r.phone, car: r.plate, shift: r.shift, from: hm(r.starts_at), to: hm(r.ends_at), blocked: r.blocked || undefined })),
    freelance_cover: (free ?? []).length ? (free ?? []).map((f) => ({ shift: f.shift, target: Number(f.target ?? 0), paid: Number(f.paid_amount ?? 0), status: f.status })) : undefined,
    call_center: (cc ?? []).map((s) => ({ agent: (agents ?? []).find((a) => a.id === s.agent_id)?.full_name, station: s.station, slot: s.slot, started: hm(s.started_at), ended: hm(s.ended_at) ?? "still on shift" })),
  };
}

// ------------------------------------------------------------ trips
async function trips(input: Json, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  const from = day(input?.from) ?? today, to = day(input?.to) ?? from;
  let qy = db.from("platform_trips").select("id, status, created_at, completed_at, pickup_address, destination_address, driver_name, vehicle_plate, total_fare, payment_method, rider_kind").gte("created_at", `${from}T00:00:00+02:00`).lte("created_at", `${to}T23:59:59+02:00`).order("created_at", { ascending: false }).limit(2000);
  const name = clean(input?.driver ?? "", 40), plate = clean(input?.plate ?? "", 20);
  if (name) qy = qy.ilike("driver_name", `%${name}%`);
  if (plate) qy = qy.ilike("vehicle_plate", `%${plate.replace(/\s/g, "%")}%`);
  const { data } = await qy;
  const list = data ?? [];
  if (!list.length) return { from, to, count: 0, note: "No trips in these dates that this person can see." };
  const byStatus: Record<string, number> = {};
  for (const t of list) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  const done = list.filter((t) => t.status === "completed");
  const perDriver = new Map<string, { trips: number; fares: number }>();
  for (const t of done) { const k = t.driver_name ?? "Unknown"; const g = perDriver.get(k) ?? { trips: 0, fares: 0 }; g.trips++; g.fares += Number(t.total_fare ?? 0); perDriver.set(k, g); }
  const hm = (t: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
  return {
    from, to, count: list.length, by_status: byStatus, completed_fares: Math.round(done.reduce((s, t) => s + Number(t.total_fare ?? 0), 0)),
    drivers: [...perDriver.entries()].sort((a, b) => b[1].trips - a[1].trips).slice(0, 15).map(([driver, g]) => ({ driver, trips: g.trips, fares: Math.round(g.fares) })),
    latest: list.slice(0, 12).map((t) => ({ trip: t.id, at: hm(t.created_at), status: t.status, from: t.pickup_address, to: t.destination_address, driver: t.driver_name, car: t.vehicle_plate, fare: Number(t.total_fare ?? 0) || undefined, paid_by: t.payment_method ?? undefined })),
    note: list.length >= 2000 ? "Only the 2,000 latest trips were counted." : undefined,
  };
}

// ------------------------------------------------------------ companies
async function companies(q: string, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  let qy = db.from("business_clients").select("id, name, status, billing_cycle, payment_terms_days, fare_discount_pct, contact_name, contact_phone").order("name");
  if (q) qy = qy.ilike("name", `%${q}%`);
  const { data: list } = await qy;
  if (!list?.length) return { companies: [], note: q ? `No company called "${q}" that this person can see.` : "No companies that this person can see." };
  const ids = list.map((c) => c.id);
  const month = today.slice(0, 8) + "01";
  const [{ data: cars }, { data: ct }, { data: inv }] = await Promise.all([
    db.from("vehicles").select("plate_number, company_client_id").in("company_client_id", ids),
    db.from("business_client_trips").select("client_id, status, invoice_id, trip:platform_trips(status, created_at, total_fare)").in("client_id", ids).gte("added_at", `${shiftDay(month, -31)}T00:00:00Z`),
    db.from("business_invoices").select("client_id, total, amount_paid, status, due_date").in("client_id", ids).in("status", ["issued", "part_paid"]),
  ]);
  return {
    today,
    companies: list.map((c) => {
      const mine = (ct ?? []).filter((x: Json) => x.client_id === c.id && x.trip?.status === "completed");
      const thisMonth = mine.filter((x: Json) => String(x.trip.created_at).slice(0, 10) >= month);
      const unpaid = (inv ?? []).filter((i) => i.client_id === c.id);
      return {
        name: c.name, status: c.status, invoiced: c.billing_cycle, pays_within_days: c.payment_terms_days, discount_on_fares: Number(c.fare_discount_pct) ? `${Number(c.fare_discount_pct)}%` : undefined,
        contact: c.contact_name ? `${c.contact_name}${c.contact_phone ? ` (${c.contact_phone})` : ""}` : undefined,
        cars_working_for_them: (cars ?? []).filter((v) => v.company_client_id === c.id).map((v) => v.plate_number),
        trips_this_month: thisMonth.length, fares_this_month: Math.round(thisMonth.reduce((s: number, x: Json) => s + Number(x.trip.total_fare ?? 0), 0)),
        trips_waiting_to_be_verified: mine.filter((x: Json) => x.status === "pending").length,
        verified_not_invoiced: mine.filter((x: Json) => x.status === "verified" && !x.invoice_id).length,
        unpaid_invoices: unpaid.length ? { count: unpaid.length, due: unpaid.reduce((s, i) => s + Number(i.total) - Number(i.amount_paid), 0), overdue: unpaid.filter((i) => i.due_date < today).length } : "none",
      };
    }),
  };
}

// ------------------------------------------------------------ Non-Insiders
async function nonInsiders(q: string, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  const out: Json = {};
  const { count } = await db.from("platform_drivers").select("id", { count: "exact", head: true });
  out.non_insider_drivers = count ?? 0;
  if (q) {
    const cols = "full_name, phone, email, is_owner, notes, car:platform_cars(plate_number, make, model, color, is_branded, allows_branding, branding_status, device_status, willing_to_buy_device)";
    const found = new Map<string, Json>();
    const add = (rows: Json[] | null) => (rows ?? []).forEach((r) => found.set(r.phone ?? r.full_name, r));
    add((await db.from("platform_drivers").select(cols).ilike("full_name", `%${q}%`).limit(6)).data);
    const digits = q.replace(/\D/g, "");
    if (digits.length >= 4) add((await db.from("platform_drivers").select(cols).ilike("phone", `%${digits.slice(-9)}%`).limit(6)).data);
    const { data: pc } = await db.from("platform_cars").select("id").ilike("plate_number", `%${q.replace(/\s/g, "%")}%`).limit(4);
    if (pc?.length) add((await db.from("platform_drivers").select(cols).in("car_id", pc.map((c) => c.id)).limit(6)).data);
    out.matches = [...found.values()].slice(0, 6).map((d) => ({ name: d.full_name, phone: d.phone, owns_the_car: d.is_owner ?? undefined, car: d.car ? { plate: d.car.plate_number, car: [d.car.make, d.car.model, d.car.color].filter(Boolean).join(" "), branded: d.car.is_branded, branding: d.car.branding_status ?? undefined, device: d.car.device_status ?? undefined } : null, notes: d.notes ?? undefined }));
  }
  const [{ data: signups }, { data: calls }] = await Promise.all([
    db.from("branding_signups").select("driver_name, vehicle_plate, wants_branding, wants_device, price, status, appointment_date, paid_amount, created_at").order("created_at", { ascending: false }).limit(300),
    db.from("trip_calls").select("status, outcome, called_at").gte("called_at", `${today}T00:00:00+02:00`),
  ]);
  const byStatus: Record<string, number> = {};
  for (const s of signups ?? []) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
  out.branding_signups = { by_status: byStatus, open: (signups ?? []).filter((s) => !["completed", "cancelled"].includes(s.status)).slice(0, 15).map((s) => ({ driver: s.driver_name, car: s.vehicle_plate, wants: [s.wants_branding && "branding", s.wants_device && "device"].filter(Boolean).join(" + "), price: Number(s.price ?? 0) || undefined, status: s.status, appointment: s.appointment_date ?? undefined })) };
  out.calls_after_trips_today = { made: (calls ?? []).length, by_outcome: (calls ?? []).reduce((m: Record<string, number>, c) => { const k = c.outcome ?? c.status; m[k] = (m[k] ?? 0) + 1; return m; }, {}) };
  return out;
}

// ------------------------------------------------------------ counts
async function overview(ctx: Ctx): Promise<Json> {
  const { db } = ctx;
  const [{ data: cars }, { data: drivers }, { data: people }, { data: depts }, { count: owners }, { data: pd }, { data: pc }] = await Promise.all([
    db.from("vehicles").select("id, idle_reason, company_client_id, owner_id"),
    db.from("drivers").select("stage, contract_status, vehicle_id, gender"),
    db.from("profiles").select("role, department_id, gender").eq("is_active", true).is("terminated_at", null),
    db.from("departments").select("id, name"),
    db.from("vehicle_owners").select("id", { count: "exact", head: true }),
    db.from("platform_drivers").select("car_id"),
    db.from("platform_cars").select("is_branded, device_status, branding_status"),
  ]);
  const tally = (xs: (string | null | undefined)[]) => xs.reduce((m: Record<string, number>, x) => { const k = x ?? "not set"; m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const onCar = new Set((drivers ?? []).filter((d) => d.vehicle_id && d.contract_status !== "ended" && d.contract_status !== "terminated").map((d) => d.vehicle_id));
  const dept = new Map((depts ?? []).map((d) => [d.id, d.name]));
  const hidden = "this person cannot see these";
  return {
    cars: cars?.length ? {
      total: cars.length, on_the_road: cars.filter((c) => !c.idle_reason).length,
      stopped: tally(cars.filter((c) => c.idle_reason).map((c) => c.idle_reason)),
      working_for_a_company: cars.filter((c) => c.company_client_id).length,
      with_a_driver: cars.filter((c) => onCar.has(c.id)).length, without_a_driver: cars.filter((c) => !onCar.has(c.id)).length,
      with_an_owner: cars.filter((c) => c.owner_id).length,
    } : hidden,
    drivers: drivers?.length ? { total: drivers.length, on_a_car: drivers.filter((d) => d.vehicle_id).length, by_stage: tally(drivers.map((d) => d.stage)), by_contract: tally(drivers.map((d) => d.contract_status)),
      by_gender: tally(drivers.map((d) => d.gender ?? "not recorded yet")),
      by_gender_with_an_active_contract: tally(drivers.filter((d) => d.contract_status === "active").map((d) => d.gender ?? "not recorded yet")) } : hidden,
    team: people?.length ? { total: people.length, by_department: tally(people.map((p) => (p.role === "managing_director" ? "Managing Director" : dept.get(p.department_id) ?? null))), by_gender: tally(people.map((p) => p.gender ?? "not recorded yet")) } : hidden,
    car_owners: owners ?? hidden,
    non_insiders: pd?.length || pc?.length ? { drivers: pd?.length ?? 0, with_a_car: (pd ?? []).filter((d) => d.car_id).length, cars: pc?.length ?? 0, branded: (pc ?? []).filter((c) => c.is_branded).length, device: tally((pc ?? []).map((c) => c.device_status)), branding: tally((pc ?? []).map((c) => c.branding_status)) } : hidden,
  };
}

// ------------------------------------------------------------ performance
async function pages<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null }>, max = 5): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < max; i++) { const { data } = await q(i * 1000, i * 1000 + 999); out.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  return out;
}

async function driverPerformance(n: number, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  const fromDay = shiftDay(today, -(n - 1));
  const from = `${fromDay}T00:00:00+02:00`;
  const seesMoney = await canSeeMoney(ctx);
  const insiderRows = seesMoney ? null : await insiders(ctx);
  const { data: drivers } = insiderRows ? { data: insiderRows } : await db.from("drivers").select("id, full_name, phone, vehicle_id, shift, rest_day, contract_status, start_date, pauses:driver_pauses(start_date, end_date, approval_status)").eq("contract_status", "active").not("vehicle_id", "is", null);
  if (!drivers?.length) return { error: "No drivers on our cars that this person can see." };
  const { data: plates } = insiderRows ? { data: insiderRows.map((d) => ({ id: d.plate, plate_number: d.plate })) } : await db.from("vehicles").select("id, plate_number").in("id", drivers.map((d) => d.vehicle_id));
  const plateOf = new Map((plates ?? []).map((v) => [v.id, v.plate_number]));
  const { data: acc } = await db.from("platform_driver_status").select("platform_driver_id, kivu_driver_id").in("kivu_driver_id", drivers.map((d) => d.id));
  const pidsOf = (id: string) => (acc ?? []).filter((a) => a.kivu_driver_id === id).map((a) => a.platform_driver_id);
  const pids = (acc ?? []).map((a) => a.platform_driver_id);
  // Time online in their own hours: the same rules as the Driver performance page.
  const { data: hrs } = await db.from("fleet_shift_hours").select("shift, starts, ends");
  const hours: ShiftHours = { day: { ...DEFAULT_HOURS.day }, night: { ...DEFAULT_HOURS.night } };
  for (const x of (hrs ?? []) as { shift: "day" | "night"; starts: string; ends: string }[]) hours[x.shift] = { starts: x.starts.slice(0, 5), ends: x.ends.slice(0, 5) };
  const startMs = Date.parse(from), nowMs = Date.now(), DAYMS = 86400_000;
  const log = pids.length ? await pages<LogEntry>((a, b) => db.from("driver_online_log").select("platform_driver_id, is_online, at").in("platform_driver_id", pids).gte("at", new Date(startMs - DAYMS).toISOString()).order("at").range(a, b), 30) : [];
  const { data: live } = pids.length ? await db.from("platform_driver_status").select("platform_driver_id, is_online").in("platform_driver_id", pids) : { data: [] };
  const onlineNow = new Map((live ?? []).map((x) => [x.platform_driver_id, !!x.is_online]));
  const dayList = Array.from({ length: n }, (_, i) => shiftDay(fromDay, i));
  const hm = (m: number) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}`;
  const timeOnline = (d: Json, mine: number[]) => {
    if (!mine.length) return "not in the app";
    const r = { id: d.id, full_name: d.full_name, phone: d.phone, vehicle_id: d.vehicle_id, plate: null, shift: d.shift, rest_day: d.rest_day, contract_status: d.contract_status, start_date: d.start_date, pauses: d.pauses } as RosterDriver;
    const mins = (a: number, b: number) => Math.max(0, ...mine.map((pid) => onlineMinutes(pid, log, onlineNow.get(pid) ?? false, a, Math.min(b, nowMs))));
    let due = 0, inHours = 0, all = 0, workDays = 0;
    for (const day of dayList) {
      const ds = Date.parse(`${day}T00:00:00+02:00`);
      if (ds > nowMs || (d.start_date && day < d.start_date)) continue;
      all += mins(ds, ds + DAYMS);
      const wins: [number, number][] = !d.shift ? [] : d.shift === "full"
        ? (expectedFor(hours, "day", day, [r], []).length ? [[ds, ds + DAYMS]] : [])
        : expectedFor(hours, d.shift, day, [r], []).map((e) => [e.start, e.end] as [number, number]);
      let dayDue = 0;
      for (const [a, b] of wins) { const end = Math.min(b, nowMs); if (end <= a) continue; dayDue += (end - a) / 60000; inHours += mins(a, end); }
      if (dayDue > 0) workDays++;
      due += dayDue;
    }
    return { in_their_hours: `${hm(inHours)} of ${hm(due)}`, share_of_their_hours: due ? `${Math.round(Math.min(1, inHours / due) * 100)}%` : "no hours due", work_days: workDays, online_at_any_time: hm(all) };
  };
  const [trips, offers] = pids.length ? await Promise.all([
    pages<Json>((a, b) => db.from("platform_trips").select("platform_driver_id, status, total_fare").in("platform_driver_id", pids).gte("created_at", from).range(a, b)),
    pages<Json>((a, b) => db.from("platform_trip_offers").select("platform_driver_id, status, responded_at").in("platform_driver_id", pids).gte("offered_at", from).range(a, b)),
  ]) : [[], []];
  const money = await canSeeMoney(ctx);
  let paid: Json[] = [], fines: Json[] = [], rows: Json[] = [], wkPays: Json[] = [], notes: Json[] = [];
  if (money) {
    const week = sundayOf(today);
    const ids = drivers.map((d) => d.id);
    [paid, fines, rows, wkPays, notes] = await Promise.all([
      db.from("driver_deposits").select("driver_id, amount").in("driver_id", ids).gte("paid_date", fromDay).lte("paid_date", today).then((r) => r.data ?? []),
      db.from("driver_fines").select("driver_id, amount").in("driver_id", ids).gte("fine_date", fromDay).then((r) => r.data ?? []),
      db.from("recovery_driver_weeks").select("*").eq("week_start", week).in("driver_id", ids).then((r) => r.data ?? []),
      db.from("driver_deposits").select("driver_id, amount, covers").in("driver_id", ids).gte("paid_date", week).lte("paid_date", shiftDay(week, 6)).then((r) => r.data ?? []),
      db.from("recovery_day_notes").select("driver_id, day, kind, charged").in("driver_id", ids).gte("day", week).lte("day", shiftDay(week, 6)).then((r) => r.data ?? []),
    ]);
  }
  const list = drivers.map((d) => {
    const mine = new Set(pidsOf(d.id));
    const t = trips.filter((x) => mine.has(x.platform_driver_id));
    const done = t.filter((x) => x.status === "completed");
    const o = offers.filter((x) => mine.has(x.platform_driver_id));
    const accepted = o.filter((x) => x.status === "accepted").length, refused = o.filter((x) => x.status === "rejected").length;
    const ignored = o.filter((x) => x.status === "expired" && !x.responded_at).length, dropped = o.filter((x) => x.status === "cancelled").length;
    const answered = accepted + refused + ignored + dropped;
    const out: Json = {
      name: d.full_name, car: plateOf.get(d.vehicle_id) ?? null, in_the_app: mine.size > 0 || undefined,
      time_online: timeOnline(d, [...mine]),
      trips_done: done.length, fares: Math.round(done.reduce((s2, x) => s2 + Number(x.total_fare ?? 0), 0)),
      offers: answered ? { accepted, refused, ignored, dropped, acceptance: `${Math.round((accepted / answered) * 100)}%` } : "none",
    };
    if (money) {
      out.paid_in_period = paid.filter((p) => p.driver_id === d.id).reduce((s2, p) => s2 + Number(p.amount), 0);
      const dw = rows.find((r) => r.driver_id === d.id);
      if (dw) out.owes_now = Math.round(weekMoney(dw as DW, wkPays.filter((p) => p.driver_id === d.id) as Pay[], notes.filter((x) => x.driver_id === d.id) as Note[], today).owesNow);
      const f = fines.filter((x) => x.driver_id === d.id);
      if (f.length) out.fines_in_period = { count: f.length, amount: f.reduce((s2, x) => s2 + Number(x.amount), 0) };
    }
    return out;
  }).sort((a, b) => b.trips_done - a.trips_done || b.fares - a.fares);
  return {
    period: `last ${n} days (${fromDay} to ${today})`, drivers: list,
    how_to_read: "Trips and fares from the Kivu Ride app. Acceptance = accepted / offers the driver answered or ignored (offers taken by another driver first are left out). Owes now: this week's balance (+ owes, - ahead). time_online: minutes online during their own shift hours (day, night, or the whole day for day & night and Solo car), skipping rest days, approved pauses and days before they started; the most online app account counts when a driver has several.",
  };
}

async function staffPerformance(n: number, ctx: Ctx): Promise<Json> {
  const { db, today } = ctx;
  const fromDay = shiftDay(today, -(n - 1));
  const from = `${fromDay}T00:00:00+02:00`;
  const [{ data: people }, { data: depts }, tasksAll, { data: tickets }, { data: calls }, { data: shifts }, { data: deps }] = await Promise.all([
    db.from("profiles").select("id, full_name, role, department_id").eq("is_active", true).is("terminated_at", null),
    db.from("departments").select("id, name"),
    pages<Json>((a, b) => db.from("tasks").select("user_id, date, completed, completed_at, is_carried_over, review_status, smart_key").gte("date", fromDay).lte("date", today).range(a, b)),
    db.from("call_tickets").select("created_by, resolved_by, resolved_on_call, created_at, resolved_at").gte("created_at", from),
    db.from("trip_calls").select("called_by").gte("called_at", from),
    db.from("call_center_shifts").select("agent_id, late_minutes").gte("started_at", from),
    db.from("driver_deposits").select("created_by").gte("created_at", from),
  ]);
  const dept = new Map((depts ?? []).map((d) => [d.id, d.name]));
  const kigaliDay = (t: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date(t));
  const list = (people ?? []).map((p) => {
    const all = tasksAll.filter((x) => x.user_id === p.id);
    const t = all.filter((x) => !x.smart_key);
    const smart = all.filter((x) => x.smart_key);
    const done = t.filter((x) => x.completed);
    const onDay = done.filter((x) => x.completed_at && kigaliDay(x.completed_at) <= x.date).length;
    const sh = (shifts ?? []).filter((x) => x.agent_id === p.id);
    const out: Json = {
      name: p.full_name, department: p.role === "managing_director" ? "Managing Director" : dept.get(p.department_id) ?? null,
      smart_tasks: smart.length ? { days_with_work_waiting: smart.length, cleared: smart.filter((x) => x.completed).length } : undefined,
      tasks: t.length ? { given: t.length, done: done.length, done_rate: `${Math.round((done.length / t.length) * 100)}%`, done_on_the_day: onDay, carried_over: t.filter((x) => x.is_carried_over).length, reviewed_as_not_done: t.filter((x) => x.review_status === "not_done").length || undefined } : (smart.length ? "only smart tasks" : "no tasks seen"),
    };
    const opened = (tickets ?? []).filter((x) => x.created_by === p.id).length, resolved = (tickets ?? []).filter((x) => x.resolved_by === p.id).length;
    if (opened || resolved) out.call_center_cases = { opened, resolved, solved_on_the_call: (tickets ?? []).filter((x) => x.created_by === p.id && x.resolved_on_call).length };
    const c = (calls ?? []).filter((x) => x.called_by === p.id).length;
    if (c) out.calls_after_trips = c;
    if (sh.length) out.shifts = { count: sh.length, late: sh.filter((x) => Number(x.late_minutes ?? 0) > 0).length, minutes_late_in_total: sh.reduce((s2, x) => s2 + Number(x.late_minutes ?? 0), 0) };
    const r = (deps ?? []).filter((x) => x.created_by === p.id).length;
    if (r) out.driver_payments_recorded = r;
    return out;
  });
  const seen = list.filter((x) => x.tasks !== "no tasks seen").length;
  return {
    period: `last ${n} days (${fromDay} to ${today})`, people: list,
    how_to_read: "tasks = the person's own and assigned tasks. smart_tasks are made by Kivu Daily every day from live data (e.g. payments to check) and repeat daily until the work behind them is done, so count them as days with work waiting, not as separate tasks, and never add them to the done rate. Done rate = own tasks done / given in the period. Done on the day = finished by the end of the day it was due. Compare people within the same kind of work: a Call Center agent and a Finance officer do different jobs.",
    note: seen <= 1 ? "Only your own tasks are visible to you; Administration sees everyone's." : undefined,
  };
}
