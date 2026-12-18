// Mr. Kivu's commissions lookup (18 Dec 2026): the same rules as the
// Commissions page (src/lib/commissions.ts), so both give the same numbers.
//
// - 10% of every completed trip is commission.
// - Paid in the app (Mobile Money, card, company account): the app took it.
// - Cash trips: the driver holds the fare and owes the 10%.
// - Paid = what the Call Center recorded in Commission follow-up.
// - Still owed = cash commission minus recorded paid.
// - Company trips (tagged to a company) and trips Finance or Administration
//   marked exempt carry no commission.
// Read with the asker's own token: the database decides who sees what
// (Finance, the Call Center and Administration see the follow-ups).
// No Deno or npm imports, so commissions.test.ts runs under node.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
// deno-lint-ignore no-explicit-any
export type Db = { from: (t: string) => any };

export const COMMISSION_RATE = 0.1;
const APP_METHODS = ["mobile_money", "card", "corporate"];
export const MAX_COMMISSION_DAYS = 31;

export const COMMISSIONS_TOOL = {
  name: "commissions",
  description: "Commissions owed to Kivu Ride (10% of every completed trip) between two dates (default the last 7 days, at most 31): the total expected, taken by the app, cash commission, recorded paid and still owed, and the drivers who owe the most (name, phone, cash trips, owed, the last follow-up and any promise). Optionally one driver (name or phone). The same numbers as the Commissions page. Use it when someone asks who owes commission, or whether a driver paid theirs.",
  input_schema: {
    type: "object",
    properties: {
      from: { type: "string", description: "YYYY-MM-DD" },
      to: { type: "string", description: "YYYY-MM-DD" },
      driver: { type: "string", description: "Optional driver name or phone." },
    },
    additionalProperties: false,
  },
};

export type CTrip = { id: number; total_fare: number | null; payment_method: string | null; driver_name: string | null; driver_phone: string | null; platform_driver_id: number | null; kivu_driver_id: string | null; company: unknown; decision: unknown };
export type Followup = { day: string; driver_name: string; driver_phone: string | null; amount_owed: number | null; outcome: string; promised_date: string | null; amount_paid: number | null; created_at: string };

const phoneKey = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-9);
const nameKey = (n: string | null | undefined) => (n ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const one = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const isCash = (t: CTrip) => !APP_METHODS.includes(t.payment_method ?? "cash");
// A saved decision wins; otherwise a trip tagged to a company is exempt.
export const isExempt = (t: CTrip) => {
  const d = one(t.decision as Json | Json[] | null);
  return d ? !!d.exempt : !!one(t.company as Json | Json[] | null);
};

type Row = { name: string; phone: string | null; ours: boolean; trips: number; cashTrips: number; fares: number; expected: number; cash: number; paid: number; owed: number; last: Followup | null };
const zero = () => ({ trips: 0, fares: 0, expected: 0, byApp: 0, cash: 0, paid: 0, owed: 0 });

export function summarise(all: CTrip[], followups: Followup[]) {
  const trips = all.filter((t) => !isExempt(t));
  const total = zero();
  const drivers = new Map<string, Row>();
  for (const t of trips) {
    const fare = Number(t.total_fare ?? 0), c = fare * COMMISSION_RATE, cash = isCash(t);
    total.trips++; total.fares += fare; total.expected += c;
    if (cash) total.cash += c; else total.byApp += c;
    const key = phoneKey(t.driver_phone) || `#${t.platform_driver_id ?? nameKey(t.driver_name)}`;
    let r = drivers.get(key);
    if (!r) { r = { name: (t.driver_name ?? "Unknown driver").replace(/\s+/g, " ").trim(), phone: t.driver_phone, ours: false, trips: 0, cashTrips: 0, fares: 0, expected: 0, cash: 0, paid: 0, owed: 0, last: null }; drivers.set(key, r); }
    r.trips++; r.fares += fare; r.expected += c;
    if (cash) { r.cash += c; r.cashTrips++; }
    if (t.kivu_driver_id) r.ours = true;
  }
  const byName = new Map([...drivers.values()].map((r) => [nameKey(r.name), r]));
  for (const f of followups) {
    const paid = Number(f.amount_paid ?? 0);
    const r = drivers.get(phoneKey(f.driver_phone)) ?? byName.get(nameKey(f.driver_name));
    if (r) { r.paid += paid; if (!r.last || f.created_at > r.last.created_at) r.last = f; }
    total.paid += paid;
  }
  total.owed = Math.max(0, total.cash - total.paid);
  for (const r of drivers.values()) r.owed = Math.max(0, r.cash - r.paid);
  return { total, exempt: all.length - trips.length, drivers: [...drivers.values()].sort((a, b) => b.owed - a.owed || b.expected - a.expected) };
}

const R = (n: number) => Math.round(n);
const ymd = /^\d{4}-\d{2}-\d{2}$/;
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function all<T>(make: () => Json): Promise<T[]> {
  const out: T[] = [];
  for (let lo = 0; lo < 20_000; lo += 1000) {
    const { data, error } = await make().range(lo, lo + 999);
    if (error || !data) break;
    out.push(...(data as T[]));
    if (data.length < 1000) break;
  }
  return out;
}

export async function runCommissions(input: Json, db: Db, today: string): Promise<Json> {
  let to = ymd.test(input?.to ?? "") ? input.to : today;
  let from = ymd.test(input?.from ?? "") ? input.from : shift(to, -6);
  if (from > to) [from, to] = [to, from];
  if (to > today) to = today;
  if (from > to) return { error: "Those dates are in the future. Ask for past dates." };
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (days > MAX_COMMISSION_DAYS) return { error: `At most ${MAX_COMMISSION_DAYS} days at a time. Ask for a shorter period.` };

  const start = new Date(Date.parse(`${from}T00:00:00+02:00`)).toISOString();
  const end = new Date(Date.parse(`${to}T00:00:00+02:00`) + 86_400_000).toISOString();
  const [trips, followups] = await Promise.all([
    all<CTrip>(() => db.from("platform_trips").select("id, total_fare, payment_method, platform_driver_id, driver_name, driver_phone, kivu_driver_id, company:business_client_trips(client_id), decision:commission_exemptions(exempt)")
      .eq("status", "completed").or(`and(completed_at.gte.${start},completed_at.lt.${end}),and(completed_at.is.null,requested_at.gte.${start},requested_at.lt.${end})`).order("id")),
    all<Followup>(() => db.from("commission_followups").select("day, driver_name, driver_phone, amount_owed, outcome, promised_date, amount_paid, created_at").gte("day", from).lte("day", to).order("created_at")),
  ]);
  if (!trips.length) return { from, to, note: "No completed trips this person can see in this period." };

  const s = summarise(trips, followups);
  const q = String(input?.driver ?? "").trim();
  const digits = q.replace(/\D/g, "");
  const pick = q
    ? s.drivers.filter((r) => (digits.length >= 6 && phoneKey(r.phone) === digits.slice(-9)) || nameKey(r.name).includes(nameKey(q)))
    : s.drivers.filter((r) => r.owed > 0).slice(0, 15);
  const row = (r: Row) => ({
    driver: r.name, phone: r.phone ?? undefined, kind: r.ours ? "Insider (one of our cars)" : "Non-Insider",
    trips: r.trips, cash_trips: r.cashTrips, commission_expected: R(r.expected), cash_commission: R(r.cash), recorded_paid: R(r.paid), still_owed: R(r.owed),
    last_follow_up: r.last ? { day: r.last.day, outcome: r.last.outcome, promised_for: r.last.promised_date ?? undefined, paid: r.last.amount_paid ?? undefined } : undefined,
  });
  return {
    from, to, currency: "RWF",
    totals: { trips: s.total.trips, fares: R(s.total.fares), commission_expected: R(s.total.expected), taken_by_app: R(s.total.byApp), cash_commission: R(s.total.cash), recorded_paid: R(s.total.paid), still_owed: R(s.total.owed) },
    exempt_trips: s.exempt || undefined,
    drivers: pick.map(row),
    how_to_read: q && !pick.length ? `No driver matching "${q}" had completed trips in this period.` : "Still owed = 10% of cash fares minus what the Call Center recorded as paid in Commission follow-up. Company trips and exempt trips owe nothing. The Commissions page has the same numbers; record payments there (Call Center -> Commission follow-up).",
  };
}
