// What a receipt says, from the ride itself. No imports from Deno, so node tests run it.
export type ReceiptLines = { number: string; rows: [string, string][]; totalLabel: string; total: string; test: boolean };
// The PDF's built-in font has no emoji or special letters.
const plain = (s: unknown) => String(s ?? "").normalize("NFC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "").replace(/\s+/g, " ").trim();

// deno-lint-ignore no-explicit-any
export function receiptLines(t: any): ReceiptLines | null {
  const momo = t.wa_pay_status === "paid";
  if (t.status !== "completed" && !momo) return null; // only for a finished ride
  const amount = momo ? Number(t.wa_pay_amount ?? t.fare) : Number(t.fare);
  if (!(amount > 0)) return null;
  const at = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(t.completed_at ?? t.wa_pay_at ?? t.updated_at));
  const rows: [string, string][] = [
    ["Date", at], ["Rider", plain(t.client_name)], ["From", plain(t.pickup_address)], ["To", plain(t.destination_address)],
    ["Driver", plain(t.driver_name)], ["Car", [t.vehicle_label, t.vehicle_plate].map(plain).filter(Boolean).join(", ")],
    ["Payment", momo ? "MoMo" : "Paid to the driver"], ["MoMo ref", momo ? plain(t.wa_pay_ref) : ""], ["Booking", plain(t.partner_reference)],
  ];
  return { number: plain(t.partner_reference) || String(t.id).slice(0, 8), rows: rows.filter(([, v]) => v), totalLabel: momo ? "Paid by MoMo" : "Trip fare", total: `${Math.round(amount).toLocaleString("en-US")} RWF`, test: !!t.sandbox };
}
