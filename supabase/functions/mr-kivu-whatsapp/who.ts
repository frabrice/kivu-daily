// Who a WhatsApp number belongs to (26 Dec 2026). Meta guarantees the number,
// so it alone decides what a person may see; what they say about themselves
// never does. When a number could be two different people, it gives nothing
// private: better a call to the Call Center than someone else's money.

export type DriverRow = { id: string; full_name: string; phone: string | null; phone_alt: string | null; contract_status: string | null; stage?: string | null };
export type OwnerRow = { id: string; full_name: string; phone: string | null };

const digits = (p: unknown) => String(p ?? "").replace(/\D/g, "");

/** The key records are compared by: 9 digits for a Rwandan mobile number, everything for a foreign one. */
export function whoKey(waPhone: string): string {
  const d = digits(waPhone);
  return /^250\d{9}$/.test(d) ? d.slice(-9) : d;
}
/** A phone as typed in our records ("0788 123 456", "+250 788...", "788123456") -> the same key. */
export function recordKey(p: unknown): string {
  const d = digits(p).replace(/^00/, "");
  if (/^250\d{9}$/.test(d)) return d.slice(-9);
  if (/^0\d{9}$/.test(d)) return d.slice(1);
  return d;
}
/** For the database search: finds the digits even when spaces were typed between them. */
export const loose = (key: string) => `%${key.split("").join("%")}%`;

const same = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();
const onePerson = <T extends { full_name: string }>(rows: T[]): T | null => (rows.length && rows.every((r) => same(r.full_name, rows[0].full_name)) ? rows[0] : null);

/** Only a driver whose contract is running. Their own phone comes before a second phone. */
export function pickDriver(rows: DriverRow[], waPhone: string): { driver: DriverRow | null; former: boolean } {
  const k = whoKey(waPhone);
  const mine = k.length < 9 ? [] : rows.filter((d) => recordKey(d.phone) === k || recordKey(d.phone_alt) === k);
  const now = mine.filter((d) => d.contract_status !== "ended").sort((a, b) => Number(b.stage === "active") - Number(a.stage === "active"));
  const main = now.filter((d) => recordKey(d.phone) === k);
  return { driver: onePerson(main.length ? main : now), former: mine.length > 0 && !now.length };
}
export function pickOwner(rows: OwnerRow[], waPhone: string): OwnerRow | null {
  const k = whoKey(waPhone);
  return k.length < 9 ? null : onePerson(rows.filter((o) => recordKey(o.phone) === k));
}
/** The lookup can return several people: only the one this number belongs to, by exact name and phone. */
export function onlyMe<T extends Record<string, unknown>>(matches: T[], name: string | undefined, waPhone: string): T | undefined {
  const k = whoKey(waPhone);
  return matches.find((m) => m.name === name && m.contract !== "ended" && (recordKey(m.phone) === k || recordKey(m.other_phone) === k));
}
