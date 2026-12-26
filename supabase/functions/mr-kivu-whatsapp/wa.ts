// Pure helpers for Mr. Kivu on WhatsApp: no Deno or npm imports, so
// wa.test.ts runs under node.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

export type InMsg = {
  id: string; from: string; name?: string; type: string; text?: string; mediaId?: string; mime?: string; caption?: string;
  voiceId?: string; voiceMime?: string; heard?: boolean; // a voice note; heard = text came from it
  reply?: { id: string; title: string };                                  // a tapped button or list row
  location?: { lat: number; lng: number; name?: string; address?: string }; // a shared location
};

// Meta signs every webhook with the app secret: X-Hub-Signature-256: sha256=<hex>.
export async function signatureOk(raw: string, header: string | null, secret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !secret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const want = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const got = header.slice(7).toLowerCase();
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

export async function sha256(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

// The messages in one webhook call (statuses and other events are ignored).
export function incoming(payload: Json): InMsg[] {
  const out: InMsg[] = [];
  for (const entry of payload?.entry ?? []) {
    for (const ch of entry?.changes ?? []) {
      const v = ch?.value;
      if (!v?.messages) continue;
      const names = new Map<string, string>((v.contacts ?? []).map((c: Json) => [digits(c?.wa_id), c?.profile?.name]));
      for (const m of v.messages) {
        const from = digits(m?.from);
        if (!m?.id || !from) continue;
        const base: InMsg = { id: String(m.id), from, name: names.get(from), type: String(m.type ?? "") };
        if (m.type === "text") out.push({ ...base, text: String(m.text?.body ?? "") });
        else if (m.type === "image") out.push({ ...base, mediaId: m.image?.id, mime: m.image?.mime_type, caption: m.image?.caption });
        else if (m.type === "audio" && m.audio?.id) out.push({ ...base, voiceId: String(m.audio.id), voiceMime: m.audio.mime_type });
        else if (m.type === "document") out.push({ ...base, mediaId: m.document?.id, mime: m.document?.mime_type, caption: m.document?.caption });
        else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply ?? null;
          out.push({ ...base, type: "text", text: String(r?.title ?? ""), ...(r?.id ? { reply: { id: String(r.id), title: String(r.title ?? "") } } : {}) });
        } else if (m.type === "location" && Number.isFinite(Number(m.location?.latitude)) && Number.isFinite(Number(m.location?.longitude))) {
          out.push({ ...base, location: { lat: Number(m.location.latitude), lng: Number(m.location.longitude), name: m.location.name || undefined, address: m.location.address || undefined } });
        }
        else if (m.type === "button") out.push({ ...base, type: "text", text: String(m.button?.text ?? "") });
        else out.push(base);
      }
    }
  }
  return out;
}

// "LINK 123456", "link 123 456", "Link:123456" -> "123456".
export function linkCode(text: string | undefined): string | null {
  const m = /^\s*link\s*[:\-]?\s*((?:\d\s*){6})\s*$/i.exec(text ?? "");
  return m ? m[1].replace(/\s/g, "") : null;
}

export type Card = { kind?: string; name?: string; url?: string; format?: string; title?: string };
export type RideCard = { destination?: string; pickup?: string; language?: string; use_home?: boolean; when?: string; later?: boolean };

// Mr. Kivu's answer (Markdown with card markers) -> WhatsApp text, plus the
// files to send as documents and how many forms could not be shown.
export function forWhatsApp(answer: string, appUrl: string): { text: string; files: { url: string; name: string }[]; forms: number; ride: RideCard | null } {
  const base = appUrl.replace(/\/+$/, "");
  const files: { url: string; name: string }[] = [];
  let forms = 0;
  let ride: RideCard | null = null; // he understood they want a ride: the booking steps follow
  let t = answer.replace(/\[\[mk-card:([^\]]*)\]\]/g, (_, enc) => {
    try {
      const c = JSON.parse(decodeURIComponent(enc)) as Card;
      if (c.kind === "ride") { ride = c as RideCard; return ""; }
      if (c.kind === "file" && c.url) { files.push({ url: c.url, name: c.name ?? "Kivu Ride file" }); return ""; }
    } catch { /* a broken marker is dropped */ }
    forms++;
    return "";
  });
  t = t
    .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, (_, label, path) => `${label} (${base}${path})`) // app links -> full links
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, label, url) => `${label} (${url})`)
    .replace(/\*\*([^*\n]+)\*\*/g, "*$1*") // bold
    .replace(/__([^_\n]+)__/g, "*$1*")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*") // headings
    .replace(/^\s*[-*]\s+/gm, "• ") // bullets
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: t, files, forms, ride };
}

// WhatsApp takes up to 4096 characters a message: split on paragraphs.
export function chunks(text: string, max = 3800): string[] {
  const out: string[] = [];
  let cur = "";
  for (const para of text.split(/\n\n/)) {
    const add = cur ? `${cur}\n\n${para}` : para;
    if (add.length <= max) { cur = add; continue; }
    if (cur) out.push(cur);
    if (para.length <= max) { cur = para; continue; }
    for (let i = 0; i < para.length; i += max) out.push(para.slice(i, i + max));
    cur = "";
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

// The middle part of a Supabase access token: its session_id.
export function sessionIdOf(jwt: string): string | null {
  try {
    const p = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(p + "===".slice((p.length + 3) % 4)));
    return typeof json.session_id === "string" ? json.session_id : null;
  } catch { return null; }
}

// What Mr. Kivu says to someone who isn't linked staff (a rider, a driver, anyone):
// a friendly, cheeky hello, once a day per number, that sends them to the Call
// Center's own WhatsApp or 6023 (nobody reads Mr. Kivu's number). Later messages
// get the short pointer.
export const GUEST_HELLOS = [
  "Hey there! 👋 I'm Mr. Kivu, Kivu Ride's assistant. I'd love to help, but you don't have clearance for my secret staff stuff, bro 😎🔒\n\nGood news: our Call Center can help. WhatsApp them on *0799 526 948* or call *6023*. Need a ride? You can also book in the Kivu Ride app 🚗",
  "Muraho! 👋 Mr. Kivu here, Kivu Ride's assistant. My staff-only brain is locked for you, sorry 😅🔐\n\nBut don't worry, real humans are one message away: WhatsApp our Call Center on *0799 526 948* or call *6023*. For a ride, open the Kivu Ride app 🚗💨",
  "Hello! 👋 I'm Mr. Kivu. Officially I only talk shop with the Kivu Ride team, so no clearance for you today 🕶️\n\nUnofficially: our Call Center is lovely. WhatsApp them on *0799 526 948* or call *6023*. Need a car fast? Book in the Kivu Ride app. Booking by chat with me is coming soon 😉🚗",
];
export const guestPointer = "Still just me here 😄 For a person, WhatsApp our Call Center on *0799 526 948* or call *6023* 📞";
export const guestHello = (n: number) => GUEST_HELLOS[Math.abs(n) % GUEST_HELLOS.length];

// One of Mr. Kivu's messages (booking.ts Out) -> the WhatsApp Cloud API body.
// Limits: body 1024, button title 20, list button 20, row title 24, row description 72, 10 rows.
export type OutMsg =
  | { type: "text"; body: string }
  | { type: "buttons"; body: string; buttons: { id: string; title: string }[] }
  | { type: "list"; body: string; button: string; rows: { id: string; title: string; description?: string }[] }
  | { type: "location_request"; body: string };
const cap = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
export function waBody(to: string, m: OutMsg): Json {
  if (m.type === "text") return { to, type: "text", text: { body: cap(m.body, 4000), preview_url: false } };
  if (m.type === "buttons") return { to, type: "interactive", interactive: { type: "button", body: { text: cap(m.body, 1024) }, action: { buttons: m.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: cap(b.title, 20) } })) } } };
  if (m.type === "list") return { to, type: "interactive", interactive: { type: "list", body: { text: cap(m.body, 1024) }, action: { button: cap(m.button, 20), sections: [{ title: "Kivu Ride", rows: m.rows.slice(0, 10).map((r) => ({ id: r.id.slice(0, 200), title: cap(r.title, 24), ...(r.description ? { description: cap(r.description, 72) } : {}) })) }] } } };
  return { to, type: "interactive", interactive: { type: "location_request_message", body: { text: cap(m.body, 1024) }, action: { name: "send_location" } } };
}

// The last 9 digits: how phones are compared everywhere in Kivu Daily.
export const phoneKey = (p: unknown) => digits(p).slice(-9);

/** Whose rides are real: everyone in "live"; in "test" only the chosen live numbers. The live list wins over the test list. */
export function bookingMode(phone: string, riders: string, test: string | null | undefined, live: string | null | undefined): "real" | "test" | "none" {
  const list = (s: string | null | undefined) => (s ?? "").split(/[,;\s]+/).map((x) => x.replace(/\D/g, "")).filter(Boolean);
  if (riders === "live" || list(live).includes(phone)) return "real";
  return list(test).includes(phone) ? "test" : "none";
}
