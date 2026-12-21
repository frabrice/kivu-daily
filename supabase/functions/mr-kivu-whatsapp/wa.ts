// Pure helpers for Mr. Kivu on WhatsApp: no Deno or npm imports, so
// wa.test.ts runs under node.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;

export type InMsg = { id: string; from: string; name?: string; type: string; text?: string; mediaId?: string; mime?: string; caption?: string };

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
        else if (m.type === "document") out.push({ ...base, mediaId: m.document?.id, mime: m.document?.mime_type, caption: m.document?.caption });
        else if (m.type === "interactive") out.push({ ...base, type: "text", text: String(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "") });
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

// Mr. Kivu's answer (Markdown with card markers) -> WhatsApp text, plus the
// files to send as documents and how many forms could not be shown.
export function forWhatsApp(answer: string, appUrl: string): { text: string; files: { url: string; name: string }[]; forms: number } {
  const base = appUrl.replace(/\/+$/, "");
  const files: { url: string; name: string }[] = [];
  let forms = 0;
  let t = answer.replace(/\[\[mk-card:([^\]]*)\]\]/g, (_, enc) => {
    try {
      const c = JSON.parse(decodeURIComponent(enc)) as Card;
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
  return { text: t, files, forms };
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
// a friendly, cheeky hello, once a day per number, then he leaves the chat to the
// Call Center agents, who share this number. Rider booking by chat comes later.
export const GUEST_HELLOS = [
  "Hey there! 👋 I'm Mr. Kivu, Kivu Ride's assistant. I'd love to help, but you don't have clearance for my secret staff stuff, bro 😎🔒\n\nGood news: our Call Center team will answer you right here in a moment. Need a ride right now? Call *6023* or book in the Kivu Ride app 🚗",
  "Muraho! 👋 Mr. Kivu here, Kivu Ride's assistant. My staff-only brain is locked for you, sorry 😅🔐\n\nBut don't worry, a real human from our Call Center is reading this and will reply here soon. In a hurry? Call *6023* or open the Kivu Ride app 🚗💨",
  "Hello! 👋 I'm Mr. Kivu. Officially I only talk shop with the Kivu Ride team, so no clearance for you today 🕶️\n\nUnofficially: our Call Center will reply right here very soon. Need a car fast? Call *6023* or book in the Kivu Ride app. Booking by chat with me is coming soon 😉🚗",
];
export const guestHello = (n: number) => GUEST_HELLOS[Math.abs(n) % GUEST_HELLOS.length];
