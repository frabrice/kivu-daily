// SMS through InTouch, the same gateway the Kivu Ride app uses
// (backend/app/features/payments/intouch/sms_client.py).
// Secrets: INTOUCH_SMS_USERNAME, INTOUCH_SMS_PASSWORD, INTOUCH_SMS_SENDER.

/** 0788123456, 788123456 or +250 788 123 456 -> 250788123456; null if it is not a phone number. */
export function normalizePhone(phone: string): string | null {
  let d = String(phone ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (d.length === 10 && d.startsWith("0")) d = "250" + d.slice(1);
  else if (d.length === 9 && /^7/.test(d)) d = "250" + d;
  if (d.startsWith("250")) return /^2507[2389]\d{7}$/.test(d) ? d : null;
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}

/** 250788123456 -> •••456 */
export const phoneEnd = (p: string) => `•••${p.slice(-3)}`;

export function gatewayAccepted(status: number, body: unknown): boolean {
  const b = (body ?? {}) as { success?: unknown; responses?: { status?: unknown }[] };
  return status === 200 && (b.success === true || b.success === 1 || (Array.isArray(b.responses) && String(b.responses[0]?.status ?? "-1") === "0"));
}

export async function sendSms(phone: string, message: string): Promise<boolean> {
  const user = Deno.env.get("INTOUCH_SMS_USERNAME"), pass = Deno.env.get("INTOUCH_SMS_PASSWORD");
  if (!user || !pass) { console.error("SMS: InTouch is not set up"); return false; }
  try {
    const res = await fetch("https://www.intouchsms.co.rw/api/sendsms/.json", {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${user}:${pass}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ recipients: phone, message, sender: Deno.env.get("INTOUCH_SMS_SENDER") ?? "" }),
      signal: AbortSignal.timeout(12_000),
    });
    const ok = gatewayAccepted(res.status, await res.json().catch(() => null));
    // Never the message: it holds a code.
    if (!ok) console.error(`SMS: refused for ${phoneEnd(phone)}, HTTP ${res.status}`);
    return ok;
  } catch (e) {
    console.error(`SMS: could not reach InTouch: ${(e as Error).name}`);
    return false;
  }
}
