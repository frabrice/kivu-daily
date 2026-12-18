// Mr. Kivu makes files (17 Dec 2026): "an Excel of this week's trips", "a
// PDF of Jean's payments". This module is the contract: which data a file
// can hold, what Mr. Kivu must ask first, and who may see which columns.
// It has no Deno or npm imports, so `node --test` runs its tests
// (files.test.ts) without Supabase.
//
// The rules:
// - Rows are always read with the asker's own sign-in (ctx.db carries their
//   token), so the database's row rules decide what comes back.
// - On top of that, driver money (payments, fines, balances, rates, pay
//   models) never goes in a file for someone who can't see driver money
//   (driver_money_viewer() is false, e.g. Marketing): those columns are
//   dropped and money-only data is refused. Trip fares are not driver
//   money: everyone who sees trips sees their fares (18 Dec 2026).
// - Mr. Kivu asks before making a file when the format or the period is
//   missing; he never guesses them.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
// The few query-builder calls used here, so tests can pass a fake.
// deno-lint-ignore no-explicit-any
export type Db = { from: (t: string) => any; rpc: (fn: string, args?: Json) => any };
export type FileCtx = { db: Db; today: string; money: boolean };

export type Format = "pdf" | "xlsx";
export type Column = { key: string; label: string; money?: boolean; sum?: boolean; width?: number; kind?: "date" | "datetime" | "number" | "text" };
export type Dataset = {
  key: string;
  label: string;
  what: string;
  period: boolean;          // needs from/to
  moneyOnly?: boolean;      // the whole file is driver money
  filters: string[];
  columns: Column[];        // what a person who sees driver money gets
  plainColumns?: Column[];  // what everyone else gets, when it differs (another source)
};

export const MAX_DAYS = 93;
export const MAX_ROWS = 5000;
export const LINK_MINUTES = 60;

const C = (key: string, label: string, o: Partial<Column> = {}): Column => ({ key, label, ...o });

export const DATASETS: Dataset[] = [
  {
    key: "trips", label: "Trips", what: "Kivu Ride trips in the app", period: true, filters: ["driver", "plate", "status"],
    columns: [
      C("at", "Date & time", { kind: "datetime", width: 16 }), C("status", "Status", { width: 11 }), C("from", "From", { width: 28 }), C("to", "To", { width: 28 }),
      C("driver", "Driver", { width: 20 }), C("car", "Car", { width: 11 }), C("rider", "Rider", { width: 10 }),
      C("fare", "Fare (RWF)", { sum: true, kind: "number", width: 11 }), C("paid_by", "Paid by", { width: 10 }),
    ],
  },
  {
    key: "driver_payments", label: "Driver payments", what: "what drivers paid, recorded in Recovery", period: true, moneyOnly: true, filters: ["driver", "not_confirmed_only"],
    columns: [
      C("on", "Date", { kind: "date", width: 11 }), C("driver", "Driver", { width: 24 }), C("amount", "Amount (RWF)", { money: true, sum: true, kind: "number", width: 13 }),
      C("by", "MoMo or bank", { width: 16 }), C("for", "For", { width: 12 }), C("confirmed", "Confirmed by Administration", { width: 14 }),
    ],
  },
  {
    key: "fines", label: "Fines", what: "fines on drivers or on the company", period: true, moneyOnly: true, filters: ["driver", "unpaid_only"],
    columns: [
      C("on", "Date", { kind: "date", width: 11 }), C("who", "Who", { width: 24 }), C("reason", "Reason", { width: 30 }),
      C("amount", "Amount (RWF)", { money: true, sum: true, kind: "number", width: 13 }), C("left", "Left to pay (RWF)", { money: true, sum: true, kind: "number", width: 13 }),
      C("confirmed", "Confirmed by Administration", { width: 14 }),
    ],
  },
  {
    key: "drivers", label: "Insider drivers", what: "the drivers on the cars we manage", period: false, filters: ["driver", "plate"],
    columns: [
      C("name", "Name", { width: 24 }), C("phone", "Phone", { width: 14 }), C("other_phone", "Other phone", { width: 14 }), C("car", "Car", { width: 11 }),
      C("started", "Started", { kind: "date", width: 11 }), C("stage", "Stage", { width: 12 }), C("contract", "Contract", { width: 12 }),
      C("pay_model", "Pay model", { money: true, width: 14 }),
    ],
    plainColumns: [
      C("name", "Name", { width: 24 }), C("phone", "Phone", { width: 14 }), C("other_phone", "Other phone", { width: 14 }), C("car", "Car", { width: 11 }),
      C("car_name", "Make and model", { width: 20 }), C("started", "Started", { kind: "date", width: 11 }), C("status", "Status", { width: 14 }),
    ],
  },
  {
    key: "cars", label: "Cars", what: "the cars we manage", period: false, filters: ["plate"],
    columns: [
      C("plate", "Plate", { width: 11 }), C("car", "Make and model", { width: 22 }), C("state", "State", { width: 18 }), C("company", "Works for", { width: 14 }),
      C("driver", "Driver", { width: 22 }), C("driver_phone", "Driver's phone", { width: 14 }), C("since", "Working since", { kind: "date", width: 12 }),
    ],
    plainColumns: [
      C("plate", "Plate", { width: 11 }), C("car", "Make and model", { width: 22 }), C("driver", "Driver", { width: 22 }), C("driver_phone", "Driver's phone", { width: 14 }),
      C("since", "Driver since", { kind: "date", width: 12 }),
    ],
  },
  {
    key: "team", label: "Team", what: "Kivu Ride's staff", period: false, filters: ["department"],
    columns: [C("name", "Name", { width: 24 }), C("department", "Department", { width: 16 }), C("job", "Job", { width: 22 }), C("email", "Email", { width: 28 })],
  },
  {
    key: "shifts", label: "Driving shifts", what: "who drives which car on which day", period: true, filters: ["driver", "plate"],
    columns: [
      C("day", "Day", { kind: "date", width: 11 }), C("who", "Driver", { width: 24 }), C("as", "As", { width: 12 }), C("phone", "Phone", { width: 14 }),
      C("car", "Car", { width: 11 }), C("shift", "Shift", { width: 10 }), C("from", "From", { width: 7 }), C("to", "To", { width: 7 }), C("blocked", "Blocked", { width: 9 }),
    ],
  },
  {
    key: "invoices", label: "Company invoices", what: "invoices to companies like CEVR (Finance, Business and Administration only)", period: false, filters: ["company", "unpaid_only"],
    columns: [
      C("number", "Invoice", { width: 14 }), C("company", "Company", { width: 20 }), C("issued", "Issued", { kind: "date", width: 11 }), C("due_by", "Due by", { kind: "date", width: 11 }),
      C("total", "Total (RWF)", { sum: true, kind: "number", width: 13 }), C("paid", "Paid (RWF)", { sum: true, kind: "number", width: 13 }),
      C("due", "Still due (RWF)", { sum: true, kind: "number", width: 13 }), C("status", "Status", { width: 10 }),
    ],
  },
];
const BY_KEY = new Map(DATASETS.map((d) => [d.key, d]));

export const MAKE_FILE_TOOL = {
  name: "make_file",
  description: "Make a PDF or an Excel file of Kivu Daily data for the person asking, and give them a download link (it works for one hour). Data: " +
    DATASETS.map((d) => `${d.key} (${d.what}; columns: ${(d.plainColumns ? [...new Set([...d.columns, ...d.plainColumns].map((c) => c.key))] : d.columns.map((c) => c.key)).join(", ")}${d.period ? "; needs from and to" : ""})`).join("; ") +
    ". Before you call it, make sure you know which data, PDF or Excel, and the period when it needs one; if the person did not say, ask them in one short question (suggest this week, or the dates they mentioned). Leave columns empty for the usual ones. The file holds only what this person may see: driver money is left out for people who cannot see it.",
  input_schema: {
    type: "object",
    properties: {
      dataset: { type: "string", enum: DATASETS.map((d) => d.key) },
      format: { type: "string", enum: ["pdf", "xlsx", ""], description: "pdf or xlsx (Excel). Empty if the person did not say: the tool then tells you to ask." },
      from: { type: "string", description: "First day, YYYY-MM-DD." },
      to: { type: "string", description: "Last day, YYYY-MM-DD (at most 93 days after from)." },
      columns: { type: "array", items: { type: "string" }, description: "Only these columns, in this order. Empty: the usual columns." },
      filters: {
        type: "object",
        properties: {
          driver: { type: "string", description: "A driver's name or part of it." },
          plate: { type: "string", description: "A plate or part of it." },
          status: { type: "string", description: "Trips only: completed, cancelled, ..." },
          company: { type: "string", description: "Invoices only: a company name." },
          department: { type: "string", description: "Team only: a department name." },
          unpaid_only: { type: "boolean" },
          not_confirmed_only: { type: "boolean" },
        },
        additionalProperties: false,
      },
      title: { type: "string", description: "Optional title for the file. Empty: made from the data and the dates." },
    },
    required: ["dataset", "format"],
    additionalProperties: false,
  },
};

// ------------------------------------------------------------ the plan
export type Plan = {
  dataset: Dataset; format: Format; from: string | null; to: string | null;
  columns: Column[]; leftOut: string[]; filters: Json; title: string;
};
export type PlanResult = { plan: Plan } | { ask: string } | { error: string };

const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const text = (v: unknown, max = 60) => (typeof v === "string" ? v.replace(/[%*,()\\"'`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export function columnsFor(d: Dataset, money: boolean): { columns: Column[]; dropped: Column[] } {
  const base = !money && d.plainColumns ? d.plainColumns : d.columns;
  return { columns: base.filter((c) => money || !c.money), dropped: base.filter((c) => !money && c.money) };
}

export function planFile(input: Json, money: boolean, today: string): PlanResult {
  const d = BY_KEY.get(String(input?.dataset ?? ""));
  if (!d) return { error: `There is no data called "${input?.dataset}". Choose one of: ${DATASETS.map((x) => x.key).join(", ")}.` };
  if (d.moneyOnly && !money) {
    return { error: `${d.label} are driver money, which this person cannot see (only Recovery, Fleet, Finance, IT, the Call Center and Administration can). Say it is administrative and handled by Recovery and Administration; make no file.` };
  }
  const format = input?.format === "pdf" || input?.format === "xlsx" ? input.format as Format : null;
  const missing: string[] = [];
  if (!format) missing.push("PDF or Excel");
  let from: string | null = null, to: string | null = null;
  if (d.period) {
    if (!isDay(input?.from) || !isDay(input?.to)) missing.push("which dates (for example this week, or from one day to another)");
    else {
      from = input.from; to = input.to;
      if (from! > to!) [from, to] = [to, from];
      if (to! > today) to = today;
      if (from! > today) return { error: "Those dates are in the future: there is nothing to put in the file yet." };
      if (daysBetween(from!, to!) + 1 > MAX_DAYS) return { ask: `A file covers at most ${MAX_DAYS} days. Ask which shorter period they want (for example one month).` };
    }
  }
  if (missing.length) return { ask: `Before making the file, ask the person in one short question: ${missing.join(" and ")}. Do not guess.` };

  const { columns: allowed, dropped } = columnsFor(d, money);
  let columns = allowed;
  const leftOut = dropped.map((c) => c.label);
  const wanted = Array.isArray(input?.columns) ? (input.columns as unknown[]).map(String).filter(Boolean) : [];
  if (wanted.length) {
    const known = new Map([...d.columns, ...(d.plainColumns ?? [])].map((c) => [c.key, c]));
    const unknown = wanted.filter((k) => !known.has(k));
    if (unknown.length) return { ask: `There is no column ${unknown.map((k) => `"${k}"`).join(", ")}. The columns are: ${allowed.map((c) => `${c.key} (${c.label})`).join(", ")}. Ask which they want, or use the usual ones.` };
    columns = wanted.map((k) => allowed.find((c) => c.key === k)).filter((c): c is Column => !!c);
    for (const k of wanted) { const c = known.get(k)!; if (!allowed.includes(c) && !leftOut.includes(c.label)) leftOut.push(c.label); }
    if (!columns.length) return { error: "None of those columns may go in a file for this person: they are driver money. Make no file; say it is administrative." };
  }

  const f = input?.filters && typeof input.filters === "object" ? input.filters : {};
  const filters: Json = {};
  for (const k of d.filters) {
    if (k === "unpaid_only" || k === "not_confirmed_only") { if (f[k] === true) filters[k] = true; }
    else { const v = text(f[k], 40); if (v) filters[k] = v; }
  }
  const ownTitle = typeof input?.title === "string" ? input.title.replace(/[<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const title = ownTitle || [d.label, filters.driver && `for ${filters.driver}`, filters.plate && `for ${filters.plate}`, filters.company && `for ${filters.company}`,
    from && (from === to ? `on ${from}` : `${from} to ${to}`)].filter(Boolean).join(" ");
  return { plan: { dataset: d, format: format!, from, to, columns, leftOut, filters, title } };
}

// ------------------------------------------------------------ the rows
export type Rows = { rows: Json[]; capped: boolean; note?: string };
const kigali = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const hm = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "");
const yes = (b: unknown) => (b ? "Yes" : "No");
const like = (s: string) => `%${s.replace(/\s/g, "%")}%`;
const nameMatch = (name: unknown, q: string) => String(name ?? "").toLowerCase().includes(q.toLowerCase());
const plateMatch = (plate: unknown, q: string) => String(plate ?? "").toLowerCase().replace(/\s/g, "").includes(q.toLowerCase().replace(/\s/g, ""));

async function driverIds(db: Db, name: string): Promise<{ ids: string[]; names: Map<string, string> }> {
  const { data } = await db.from("drivers").select("id, full_name").ilike("full_name", like(name)).limit(20);
  const list = (data ?? []) as Json[];
  return { ids: list.map((x) => x.id), names: new Map(list.map((x) => [x.id, x.full_name])) };
}
async function namesOf(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data } = await db.from("drivers").select("id, full_name").in("id", ids);
  return new Map(((data ?? []) as Json[]).map((x) => [x.id, x.full_name]));
}

export async function fetchRows(plan: Plan, ctx: FileCtx): Promise<Rows> {
  const { db, money } = ctx;
  const { dataset: d, from, to, filters: f } = plan;
  // A second guard: the plan never gets here for money-only data without money.
  if (d.moneyOnly && !money) return { rows: [], capped: false, note: "not allowed" };
  const cap = (rows: Json[]): Rows => ({ rows: rows.slice(0, MAX_ROWS), capped: rows.length > MAX_ROWS });

  switch (d.key) {
    case "trips": {
      let q = db.from("platform_trips").select("created_at, status, pickup_address, destination_address, driver_name, vehicle_plate, rider_kind, total_fare, payment_method")
        .gte("created_at", `${from}T00:00:00+02:00`).lte("created_at", `${to}T23:59:59+02:00`).order("created_at", { ascending: true }).limit(MAX_ROWS + 1);
      if (f.driver) q = q.ilike("driver_name", like(f.driver));
      if (f.plate) q = q.ilike("vehicle_plate", like(f.plate));
      if (f.status) q = q.eq("status", String(f.status).toLowerCase());
      const { data } = await q;
      return cap(((data ?? []) as Json[]).map((t) => ({
        at: kigali(t.created_at), status: t.status, from: t.pickup_address, to: t.destination_address, driver: t.driver_name, car: t.vehicle_plate,
        rider: t.rider_kind, fare: Number(t.total_fare ?? 0) || null, paid_by: t.payment_method,
      })));
    }
    case "driver_payments": {
      let q = db.from("driver_deposits").select("driver_id, amount, paid_date, payment_method, bank_name, status, covers")
        .gte("paid_date", from).lte("paid_date", to).order("paid_date", { ascending: true }).limit(MAX_ROWS + 1);
      if (f.driver) { const m = await driverIds(db, f.driver); if (!m.ids.length) return { rows: [], capped: false, note: `No driver called "${f.driver}".` }; q = q.in("driver_id", m.ids); }
      if (f.not_confirmed_only) q = q.neq("status", "confirmed");
      const { data } = await q;
      const list = (data ?? []) as Json[];
      const names = await namesOf(db, [...new Set(list.map((p) => p.driver_id))]);
      return cap(list.map((p) => ({
        on: p.paid_date, driver: names.get(p.driver_id) ?? "Driver", amount: Number(p.amount),
        by: p.payment_method === "bank" ? `Bank${p.bank_name ? ` (${p.bank_name})` : ""}` : p.payment_method === "momo" ? "MoMo" : p.payment_method,
        for: p.covers === "balance" ? "Old balance" : "This week", confirmed: yes(p.status === "confirmed"),
      })));
    }
    case "fines": {
      let q = db.from("driver_fines").select("id, driver_id, amount, fine_date, reason, kind, status, charged_to")
        .gte("fine_date", from).lte("fine_date", to).order("fine_date", { ascending: true }).limit(MAX_ROWS + 1);
      if (f.driver) { const m = await driverIds(db, f.driver); if (!m.ids.length) return { rows: [], capped: false, note: `No driver called "${f.driver}".` }; q = q.in("driver_id", m.ids); }
      const { data } = await q;
      const list = (data ?? []) as Json[];
      const ids = list.map((x) => x.id);
      const { data: fp } = ids.length ? await db.from("driver_fine_payments").select("fine_id, amount").in("fine_id", ids) : { data: [] };
      const names = await namesOf(db, [...new Set(list.map((x) => x.driver_id).filter(Boolean))]);
      let rows = list.map((x) => {
        const paid = ((fp ?? []) as Json[]).filter((p) => p.fine_id === x.id).reduce((s, p) => s + Number(p.amount), 0);
        return { on: x.fine_date, who: x.charged_to === "company" ? "Kivu Ride (company)" : names.get(x.driver_id) ?? "Driver", reason: x.reason ?? x.kind ?? "", amount: Number(x.amount), left: Math.max(Number(x.amount) - paid, 0), confirmed: yes(x.status === "confirmed") };
      });
      if (f.unpaid_only) rows = rows.filter((r) => r.left > 0);
      return cap(rows);
    }
    case "drivers": {
      if (!money) {
        // The Call Center reads Insiders through call_center_our_drivers(): no money in it.
        const { data } = await db.rpc("call_center_our_drivers");
        let list = ((data ?? []) as Json[]).map((x) => ({
          name: x.name, phone: x.phone, other_phone: x.phone_alt ?? "", car: x.plate, car_name: [x.make, x.model, x.color, x.year].filter(Boolean).join(" "),
          started: x.started ?? "", status: x.on_hold ? "On hold" : x.not_cleared ? "Not cleared to drive" : "Active",
        }));
        if (f.driver) list = list.filter((r) => nameMatch(r.name, f.driver));
        if (f.plate) list = list.filter((r) => plateMatch(r.car, f.plate));
        return cap(list.sort((a, b) => String(a.name).localeCompare(String(b.name))));
      }
      let q = db.from("drivers").select("full_name, phone, phone_alt, vehicle_id, start_date, stage, contract_status, model").order("full_name").limit(MAX_ROWS + 1);
      if (f.driver) q = q.ilike("full_name", like(f.driver));
      const { data } = await q;
      const list = (data ?? []) as Json[];
      const carIds = [...new Set(list.map((x) => x.vehicle_id).filter(Boolean))];
      const { data: cars } = carIds.length ? await db.from("vehicles").select("id, plate_number").in("id", carIds) : { data: [] };
      const plate = new Map(((cars ?? []) as Json[]).map((c) => [c.id, c.plate_number]));
      let rows = list.map((x) => ({ name: x.full_name, phone: x.phone, other_phone: x.phone_alt ?? "", car: plate.get(x.vehicle_id) ?? "", started: x.start_date ?? "", stage: x.stage ?? "", contract: x.contract_status ?? "", pay_model: x.model ?? "" }));
      if (f.plate) rows = rows.filter((r) => plateMatch(r.car, f.plate));
      return cap(rows);
    }
    case "cars": {
      if (!money) {
        const { data } = await db.rpc("call_center_our_drivers");
        let list = ((data ?? []) as Json[]).map((x) => ({ plate: x.plate, car: [x.make, x.model, x.color, x.year].filter(Boolean).join(" "), driver: x.name, driver_phone: x.phone, since: x.started ?? "" }));
        if (f.plate) list = list.filter((r) => plateMatch(r.plate, f.plate));
        return cap(list.sort((a, b) => String(a.plate).localeCompare(String(b.plate))));
      }
      let q = db.from("vehicles").select("id, plate_number, make, model, color, year, idle_reason, company_client_id, operation_start_date").order("plate_number").limit(MAX_ROWS + 1);
      if (f.plate) q = q.ilike("plate_number", like(f.plate));
      const { data } = await q;
      const list = (data ?? []) as Json[];
      const ids = list.map((c) => c.id);
      const clientIds = [...new Set(list.map((c) => c.company_client_id).filter(Boolean))];
      const [{ data: drivers }, { data: clients }] = await Promise.all([
        ids.length ? db.from("drivers").select("full_name, phone, vehicle_id").in("vehicle_id", ids) : Promise.resolve({ data: [] }),
        clientIds.length ? db.from("business_clients").select("id, name").in("id", clientIds) : Promise.resolve({ data: [] }),
      ]);
      return cap(list.map((c) => {
        const ds = ((drivers ?? []) as Json[]).filter((x) => x.vehicle_id === c.id);
        return {
          plate: c.plate_number, car: [c.make, c.model, c.color, c.year].filter(Boolean).join(" "), state: c.idle_reason ? `Stopped: ${c.idle_reason}` : "Working",
          company: ((clients ?? []) as Json[]).find((x) => x.id === c.company_client_id)?.name ?? "", driver: ds.map((x) => x.full_name).join(", "),
          driver_phone: ds.map((x) => x.phone).join(", "), since: c.operation_start_date ?? "",
        };
      }));
    }
    case "team": {
      const [{ data: people }, { data: depts }] = await Promise.all([
        db.from("profiles").select("full_name, email, role, department_id, responsibility_label").eq("is_active", true).is("terminated_at", null).order("full_name"),
        db.from("departments").select("id, name"),
      ]);
      const dept = new Map(((depts ?? []) as Json[]).map((x) => [x.id, x.name]));
      let rows = ((people ?? []) as Json[]).map((p) => ({ name: p.full_name, department: p.role === "managing_director" ? "Administration" : dept.get(p.department_id) ?? "", job: p.responsibility_label ?? "", email: p.email ?? "" }));
      if (f.department) rows = rows.filter((r) => nameMatch(r.department, f.department));
      return cap(rows);
    }
    case "shifts": {
      let q = db.from("driver_shift_roster").select("day, kind, name, phone, plate, shift, starts_at, ends_at, blocked")
        .gte("day", from).lte("day", to).order("day").order("plate").limit(MAX_ROWS + 1);
      if (f.plate) q = q.ilike("plate", like(f.plate));
      if (f.driver) q = q.ilike("name", like(f.driver));
      const { data } = await q;
      return cap(((data ?? []) as Json[]).map((r) => ({ day: r.day, who: r.name, as: r.kind, phone: r.phone, car: r.plate, shift: r.shift, from: hm(r.starts_at), to: hm(r.ends_at), blocked: r.blocked ? "Yes" : "" })));
    }
    case "invoices": {
      let q = db.from("business_invoices").select("number, total, amount_paid, due_date, issue_date, status, client:business_clients(name)").order("issue_date", { ascending: true }).limit(MAX_ROWS + 1);
      if (f.unpaid_only) q = q.in("status", ["issued", "part_paid"]);
      const { data } = await q;
      let rows = ((data ?? []) as Json[]).map((i) => ({ number: i.number, company: i.client?.name ?? "", issued: i.issue_date ?? "", due_by: i.due_date ?? "", total: Number(i.total), paid: Number(i.amount_paid), due: Number(i.total) - Number(i.amount_paid), status: i.status }));
      if (f.company) rows = rows.filter((r) => nameMatch(r.company, f.company));
      return cap(rows);
    }
  }
  return { rows: [], capped: false, note: "unknown data" };
}

// Keep only the planned columns, in order: nothing else leaves this module.
export function shape(plan: Plan, rows: Json[]): (string | number | null)[][] {
  return rows.map((r) => plan.columns.map((c) => {
    const v = r[c.key];
    if (v == null || v === "") return null;
    return typeof v === "number" ? v : String(v);
  }));
}

export function totals(plan: Plan, cells: (string | number | null)[][]): (number | null)[] {
  return plan.columns.map((c, i) => (c.sum ? cells.reduce((s, r) => s + (typeof r[i] === "number" ? r[i] as number : 0), 0) : null));
}

export const fileName = (plan: Plan) => `${plan.title.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 70) || "kivu-daily"}.${plan.format}`;
