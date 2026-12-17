// Mr. Kivu looks up a rider's Kivu Explore bookings (17 Dec 2026) in the
// Kivu Ride backend: POST /api/v2/admin/explore/orders/search {phone} or
// GET /api/v2/admin/explore/orders?reference=BK-..., API-client key with
// the explore_orders.view permission.
//
// - Off until the secret KIVURIDE_EXPLORE_API_URL is set (the endpoint is
//   on the testing server first). Key: KIVURIDE_EXPLORE_API_KEY, else
//   KIVURIDE_API_KEY.
// - Only the Call Center, IT and Administration may use it.
// - No money: the backend sends none, and only the fields listed in
//   `booking()` are passed on, whatever else arrives.
// - The phone goes in the POST body, never in a URL.
// No Deno or npm imports, so `node --test` runs explore.test.ts.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
// deno-lint-ignore no-explicit-any
export type Db = { rpc: (fn: string, args?: Json) => any };
export type ExploreConfig = { url: string | null; key: string | null };
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export const EXPLORE_TOOL = {
  name: "explore_bookings",
  description: "A rider's Kivu Explore bookings (visits booked in the Kivu Ride app, with Tahura), found by the rider's phone number or the booking reference (BK-...). Returns each booking's place, type, date, guests, reference, status in words, the ride's status and pickup time, why it was cancelled, and the refund state in words. Never any amount or payment. Only the Call Center, IT and Administration can use it.",
  input_schema: {
    type: "object",
    properties: {
      phone: { type: "string", description: "The rider's phone, e.g. 0788 123 456 or +250 788 123 456." },
      reference: { type: "string", description: "The booking reference, e.g. BK-1000001." },
    },
    additionalProperties: false,
  },
};

export const STATUS_WORDS: Record<string, string> = {
  holding: "being booked: places being held, not paid",
  held: "places held for 10 minutes, not paid yet",
  hold_failed: "could not hold the places (the date was full); nothing was paid",
  paying: "the rider is paying now",
  paid: "paid; waiting for Tahura to confirm",
  confirmed: "confirmed",
  completed: "done (the visit took place)",
  cancelled: "cancelled",
  expired: "the 10-minute hold ended without payment; nothing was paid",
};
export const CANCEL_WORDS: Record<string, string> = {
  traveler: "the rider cancelled",
  host: "the host cancelled",
  weather: "cancelled for the weather",
  operations: "cancelled by Kivu Ride or Tahura operations",
  payment_failed: "the payment did not go through",
};

const ALLOWED_DEPTS = ["call_center", "it"];
export async function mayLookUp(db: Db): Promise<boolean> {
  const [md, dept] = await Promise.all([db.rpc("is_managing_director"), db.rpc("current_department_slug")]);
  return md?.data === true || ALLOWED_DEPTS.includes(String(dept?.data ?? ""));
}

// 0788..., 250788..., +250 788 ... -> +250788...; null if it isn't a Rwanda mobile number.
export function rwPhone(raw: unknown): string | null {
  const d = String(raw ?? "").replace(/[\s\-().]/g, "").replace(/^\+/, "");
  const local = d.startsWith("250") ? d.slice(3) : d.startsWith("0") ? d.slice(1) : d;
  return /^7\d{8}$/.test(local) ? `+250${local}` : null;
}
export const reference = (raw: unknown) => {
  const s = String(raw ?? "").trim().toUpperCase().replace(/\s/g, "");
  return /^BK-?\d{4,12}$/.test(s) ? s.replace(/^BK-?/, "BK-") : null;
};
const kigali = (iso: unknown) => {
  if (typeof iso !== "string" || Number.isNaN(Date.parse(iso))) return undefined;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
};

// The only fields that leave this module, whatever the backend sends.
export function booking(x: Json): Json {
  const status = String(x?.status ?? "");
  const refund = String(x?.refund_status ?? "none");
  return {
    place: x?.title ?? undefined,
    type: x?.listing_type ?? undefined,
    date: x?.date ?? undefined,
    guests: typeof x?.guests === "number" ? x.guests : undefined,
    reference: x?.reference ?? undefined,
    status: STATUS_WORDS[status] ?? (status || undefined),
    hold_ends: ["holding", "held", "paying"].includes(status) ? kigali(x?.hold_expires_at) : undefined,
    booked_at: kigali(x?.created_at),
    ride: x?.ride_status ? String(x.ride_status) : undefined,
    pickup: kigali(x?.pickup_at),
    why_cancelled: x?.cancel_reason ? CANCEL_WORDS[x.cancel_reason] ?? String(x.cancel_reason) : undefined,
    refund: refund !== "none" ? String(x?.refund_state ?? refund) : undefined,
  };
}

export async function runExploreBookings(input: Json, db: Db, cfg: ExploreConfig, fetchFn: Fetch): Promise<Json> {
  if (!(await mayLookUp(db))) {
    return { error: "Only the Call Center, IT and Administration can look up Explore bookings. Say so, and that the Call Center can help." };
  }
  if (!cfg.url || !cfg.key) {
    return { error: "Explore bookings can't be looked up yet: Kivu Explore is still being built. Take the booking reference and the rider's phone, and pass the case to Administration." };
  }
  const ref = reference(input?.reference);
  const phone = ref ? null : rwPhone(input?.phone);
  if (!ref && !phone) {
    return { error: input?.phone || input?.reference ? "That is not a Rwanda mobile number or a BK-... reference. Ask for the rider's phone (07...) or the booking reference." : "Ask for the rider's phone number or the booking reference (BK-...)." };
  }

  const base = cfg.url.replace(/\/+$/, "");
  const headers = { "X-API-Key": cfg.key, Accept: "application/json" };
  let res;
  try {
    res = ref
      ? await fetchFn(`${base}/api/v2/admin/explore/orders?reference=${encodeURIComponent(ref)}&limit=20`, { method: "GET", headers, signal: AbortSignal.timeout(10_000) })
      : await fetchFn(`${base}/api/v2/admin/explore/orders/search?limit=20`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ phone }), signal: AbortSignal.timeout(10_000) });
  } catch {
    return { error: "The Kivu Ride system did not answer. Say so, and suggest trying again in a few minutes." };
  }
  if (res.status === 401 || res.status === 403) return { error: "Kivu Daily is not allowed to read Explore bookings yet (IT must give its key the explore_orders.view permission). Say so and pass the case to Administration." };
  if (res.status === 404) return { error: "Explore bookings can't be looked up on this Kivu Ride server yet. Take the reference and phone and pass the case to Administration." };
  if (!res.ok) return { error: "The Kivu Ride system could not answer. Say so, and suggest trying again later." };

  const body = (await res.json().catch(() => null)) as Json | null;
  // The standard envelope: {success, message, data: {items, total, page, ...}}.
  const items = Array.isArray(body?.data?.items) ? body!.data.items : Array.isArray(body?.items) ? body!.items : [];
  const list = (items as Json[]).map(booking);
  if (!list.length) {
    return { bookings: [], note: ref ? `No Explore booking with the reference ${ref}.` : "No Explore bookings for this phone number. Check the number, or ask for the booking reference." };
  }
  return {
    found_by: ref ? `reference ${ref}` : "the rider's phone",
    bookings: list,
    money: "No amounts here on purpose: refunds and payments are handled by Administration. Tell the rider the refund state in words only.",
  };
}

// What the question log keeps: never the whole phone number.
export const logExplore = (input: Json) => ({
  name: EXPLORE_TOOL.name,
  input: input?.reference ? { reference: String(input.reference).slice(0, 20) } : { phone: input?.phone ? `…${String(input.phone).replace(/\D/g, "").slice(-3)}` : "" },
});
