import { localNumber, type Out, rwf, rwPhone } from "./booking.ts";
import { type Lang, say } from "./lang.ts";

// Paying a WhatsApp ride by MoMo. The Kivu Ride app does the charging
// (POST /v2/partner/trips/{id}/pay): the amount always comes from the trip,
// and asking twice never charges twice. Here: the buttons, and reading the answer (the words are in lang.ts).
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

type L = Lang | null | undefined;
export function payOffer(id: string, amount: number | null, driver: string, lang?: L): Out {
  const w = say(lang), name = driver === w.yourDriver ? driver.toLowerCase() : driver;
  return { type: "buttons", body: w.pay.offer(rwf(amount), name), buttons: [{ id: `pay:${id}:me`, title: w.pay.momo }, { id: `pay:${id}:cash`, title: w.pay.cash }, { id: `pay:${id}:more`, title: w.pay.more }] };
}
export function payMore(id: string, lang?: L): Out {
  const w = say(lang).pay;
  return { type: "buttons", body: w.what, buttons: [{ id: `pay:${id}:other`, title: w.another }, { id: `pay:${id}:wrong`, title: w.wrong }, { id: `pay:${id}:cash`, title: w.cash }] };
}
export const waitingText = (amount: number | null, phone: string | null, lang?: L) => say(lang).pay.waiting(rwf(amount), phone ? localNumber(phone) : null);
export const cashText = (pending: boolean, lang?: L) => (pending ? say(lang).pay.cashWaiting : say(lang).pay.cashOk);
export const paidText = (amount: number | null, late: boolean, lang?: L) => say(lang).pay.paid(rwf(amount)) + (late ? `\n\n${say(lang).pay.late}` : "");
export function notPaid(id: string, s: "failed" | "expired", lang?: L): Out {
  const w = say(lang).pay;
  return { type: "buttons", body: w[s], buttons: [{ id: `pay:${id}:me`, title: w.again }, { id: `pay:${id}:other`, title: w.another }, { id: `pay:${id}:cash`, title: w.cash }] };
}
export function cannotPay(why: "closed" | "too_many" | "bad_phone" | "off" | "not_asked" | "slow_down", lang?: L): string {
  const w = say(lang).pay;
  return why === "closed" ? w.closed : why === "too_many" ? w.tooMany : why === "slow_down" ? w.slowDown : why === "bad_phone" ? w.badPhone : w.off;
}

const PAY = /^\s*(pay|pay now|i want to pay|pay (with|by) momo|momo|(n(da)?shaka )?kwishyura( na momo)?|ndishyura|ishyura|(je veux |je voudrais )?payer( (par|avec) momo)?)\s*[.!]*\s*$/i;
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
