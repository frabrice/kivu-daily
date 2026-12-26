import { localNumber, type Out, REACH_US, rwf, rwPhone } from "./booking.ts";

// Paying a WhatsApp ride by MoMo. The Kivu Ride app does the charging
// (POST /v2/partner/trips/{id}/pay): the amount always comes from the trip,
// and asking twice never charges twice. Here: the words, and reading the answer.
// Nobody ever types a PIN in the chat; the rider approves on their own phone.

export type PayStatus = "pending" | "paid" | "failed" | "expired";
export type Paid = { status: PayStatus; amount: number | null; ref: string | null };
// deno-lint-ignore no-explicit-any
type Res = { status: number; ok: boolean; body: any; timedOut?: boolean };

/** The app's answer. "unknown": it may or may not have asked the rider, so never say it failed. */
export function readPay(r: Res): Paid | "not_asked" | "unknown" | "closed" | "too_many" | "bad_phone" | "off" | "slow_down" {
  if (r.ok) {
    const p = r.body?.data ?? {};
    return ["pending", "paid", "failed", "expired"].includes(p.status) ? { status: p.status, amount: Number(p.amount) || null, ref: p.reference ?? null } : "unknown";
  }
  if (r.timedOut || r.status === 0 || r.status >= 500) return "unknown";
  if (r.status === 404) return "not_asked";
  if (r.status === 400) return "closed";
  if (r.status === 429) return "too_many";
  if (r.status === 422) return "bad_phone";
  return "off"; // 401, 403: our side
}

export const payOffer = (id: string, amount: number | null, driver: string): Out => ({
  type: "buttons", body: `You've arrived! 🏁 Your fare is *${rwf(amount)}*.\n\nPay by MoMo right here, or give ${driver} cash.`,
  buttons: [{ id: `pay:${id}:me`, title: "📱 Pay by MoMo" }, { id: `pay:${id}:cash`, title: "💵 Cash" }, { id: `pay:${id}:more`, title: "Something else" }],
});
export const payMore = (id: string): Out => ({
  type: "buttons", body: "No problem. What do you need?",
  buttons: [{ id: `pay:${id}:other`, title: "Another number" }, { id: `pay:${id}:wrong`, title: "Fare looks wrong" }, { id: `pay:${id}:cash`, title: "💵 Cash" }],
});
export const wrongFare = (ref: string | null) => `Thanks for telling me 🙏 Please don't pay by MoMo yet. ${ref ? `The Call Center has your case (*${ref}*) and will contact you on this number.` : ""} To sort it out right now, ${REACH_US}.`.replace("  ", " ");
export const askPayNumber = "Which MTN or Airtel number should pay? 📱 Type it like 0788 123 456.\n\nOnly use the number of someone who has agreed to pay: they get a request on their phone right away.";
export const waitingText = (amount: number | null, phone: string | null) =>
  `📲 I've asked for *${rwf(amount)}*${phone ? ` on ${localNumber(phone)}` : ""}. Approve it on that phone with your MoMo PIN. Never type your PIN here!\n\nPlease don't also pay cash while this is waiting.`;
export const unsureText = `I'm not sure the MoMo request went through 🤔 If one appears on your phone, approve it once. Please don't pay cash yet: I'm checking and will tell you in a minute.`;
export const cashText = (pending: boolean) => pending
  ? "OK, cash 💵 But a MoMo request was already sent: please *don't approve it*, or you'd pay twice. The driver may need to wait up to 3 minutes before taking cash."
  : "OK, please give the cash to the driver 💵";
export const paidText = (amount: number | null) => `Paid ✅ We got your *${rwf(amount)}*. Here's your receipt 👇`;
export const notPaid = (id: string, s: "failed" | "expired"): Out => ({
  type: "buttons", body: s === "expired" ? "The MoMo request ran out of time ⏱️ I haven't seen any payment. If that old request still shows on your phone, don't approve it. Try again, or pay the driver cash?" : "The MoMo payment didn't go through 😕 Nothing was confirmed. Check your balance and try again, or pay the driver cash?",
  buttons: [{ id: `pay:${id}:me`, title: "🔁 Try again" }, { id: `pay:${id}:other`, title: "Another number" }, { id: `pay:${id}:cash`, title: "💵 Cash" }],
});
export const cannotPay = (why: "closed" | "too_many" | "bad_phone" | "off" | "not_asked" | "slow_down") =>
  why === "closed" ? `This ride can't be paid by MoMo here: it isn't finished yet, or it's already closed. If something looks wrong, ${REACH_US}.`
  : why === "too_many" ? `That's enough tries for this ride 😅 Please pay the driver cash, or ${REACH_US}.`
  : why === "slow_down" ? `That's enough MoMo requests for today 😅 Please pay the driver cash, or ${REACH_US}.`
  : why === "bad_phone" ? "That number can't pay by MoMo. Use an MTN (078, 079) or Airtel (072, 073) number."
  : `MoMo isn't working in the chat right now 😔 Please pay the driver cash, or ${REACH_US}.`;

const PAY = /^\s*(pay|pay now|i want to pay|pay (with|by) momo|momo|kwishyura|ndashaka kwishyura|payer)\s*[.!]*\s*$/i;
export const wantsToPay = (t: string | undefined) => !!t && PAY.test(t);
export const payerPhone = (waPhone: string) => rwPhone(waPhone); // null for a number from abroad

// Who may pay here. WHATSAPP_MOMO: off (default) | test (the test and live-test
// numbers only, with real money for real rides) | on (everyone).
export function momoFor(mode: string | null | undefined, phone: string, testers: (string | null | undefined)[]): boolean {
  const m = (mode ?? "off").trim().toLowerCase();
  if (m === "on") return true;
  return m === "test" && testers.some((t) => (t ?? "").split(/[,;\s]+/).map((x) => x.replace(/\D/g, "")).filter(Boolean).includes(phone));
}
// Nobody can use the chat to bother strangers with MoMo requests.
export const MAX_ASKS_A_DAY = 8, MAX_OTHER_NUMBERS_A_DAY = 2;
/** `asked`: the numbers this chat asked in the last 24 hours, one entry per request. */
export function mayAsk(asked: string[], payer: string, own: string): boolean {
  if (asked.length >= MAX_ASKS_A_DAY) return false;
  const others = new Set(asked.filter((x) => x !== own));
  return payer === own || others.has(payer) || others.size < MAX_OTHER_NUMBERS_A_DAY;
}
/** What the app's answer means for a request we are following. null = keep waiting. */
export function settled(p: Paid | string, ageMs: number): PayStatus | "unknown" | null {
  const old = ageMs > 15 * 60_000;
  if (typeof p !== "string") return p.status !== "pending" ? p.status : old ? "unknown" : null;
  if (p === "not_asked") return ageMs > 90_000 ? "failed" : null; // our request may still be on its way
  return old ? "unknown" : null;
}
