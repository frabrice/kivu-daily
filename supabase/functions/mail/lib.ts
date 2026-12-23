// The parts of Mail that need no network, so they can be tested (lib.test.ts).

const enc = new TextEncoder(), dec = new TextDecoder();
const toB64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
export const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function aes(key: string) {
  const raw = fromB64(key.trim());
  if (raw.length !== 32) throw new Error("MAIL_KEY must be 32 bytes in base64");
  return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
/** Tied to the owner: a secret copied to someone else's row does not open. */
export async function seal(text: string, key: string, owner: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(owner) }, await aes(key), enc.encode(text));
  return `v1.${toB64(iv)}.${toB64(new Uint8Array(out))}`;
}
export async function unseal(sealed: string, key: string, owner: string): Promise<string> {
  const [v, iv, data] = sealed.split(".");
  if (v !== "v1") throw new Error("Unknown secret format");
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv), additionalData: enc.encode(owner) }, await aes(key), fromB64(data)));
}

/** "Aline <a@x.com>, b@y.com; c@z.com" -> addresses; bad ones are listed apart. */
export function parseAddresses(input: unknown): { ok: { name: string; address: string }[]; bad: string[] } {
  const ok: { name: string; address: string }[] = [], bad: string[] = [];
  for (const part of String(input ?? "").match(/(?:"[^"]*"|[^,;\n])+/g) ?? []) {
    const p = part.trim();
    if (!p) continue;
    const m = p.match(/^(.*?)<([^<>]+)>$/);
    const address = (m ? m[2] : p).trim().toLowerCase();
    if (!/^[^\s@<>()",;:\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(address)) { bad.push(p); continue; }
    if (!ok.some((x) => x.address === address)) ok.push({ name: (m ? m[1] : "").replace(/["\r\n]/g, "").trim(), address });
  }
  return { ok, bad };
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
export interface Attachment { part: string; name: string; type: string; size: number; cid: string | null }
/** What to show and what to offer as a file, from the message's structure (nothing downloaded yet). */
export function readStructure(root: Node): { html: string | null; text: string | null; files: Attachment[] } {
  const out: { html: string | null; text: string | null; files: Attachment[] } = { html: null, text: null, files: [] };
  const walk = (n: Node) => {
    if (!n) return;
    if (n.childNodes?.length && !/^message\//.test(n.type ?? "")) { n.childNodes.forEach(walk); return; }
    const type = String(n.type ?? "application/octet-stream").toLowerCase(), part = n.part ?? "1";
    const name = n.dispositionParameters?.filename ?? n.parameters?.name ?? "";
    const attached = n.disposition === "attachment" || !!name;
    if (!attached && type === "text/html" && !out.html) { out.html = part; return; }
    if (!attached && type === "text/plain" && !out.text) { out.text = part; return; }
    if (type.startsWith("multipart/")) return;
    out.files.push({ part, name: name || (type === "message/rfc822" ? "message.eml" : `file-${part}`), type, size: Math.round((n.size ?? 0) * (n.encoding === "base64" ? 0.73 : 1)), cid: n.id ? String(n.id).replace(/^<|>$/g, "") : null });
  };
  walk(root);
  return out;
}

/** Where the readable text is, to show its first words in the list. */
export function previewPart(root: Node): { part: string; html: boolean; encoding: string; charset: string } | null {
  const { text, html } = readStructure(root), part = text ?? html;
  if (!part) return null;
  let at: Node = null;
  const walk = (n: Node) => { if ((n.part ?? "1") === part && !n.childNodes?.length) at = n; n.childNodes?.forEach(walk); };
  walk(root);
  return { part, html: !text, encoding: String(at?.encoding ?? "").toLowerCase(), charset: String(at?.parameters?.charset ?? "utf-8") };
}
/** The first words of a message, from the first bytes of its text (which may stop mid-character). */
export function previewText(raw: Uint8Array, p: { html: boolean; encoding: string; charset: string }): string {
  let b = raw;
  const ascii = () => Array.from(b, (x) => String.fromCharCode(x)).join("");
  if (p.encoding === "base64") { const s = ascii().replace(/[^A-Za-z0-9+/]/g, ""); b = fromB64(s.slice(0, s.length - (s.length % 4))); }
  else if (p.encoding === "quoted-printable") {
    const s = ascii().replace(/=\r?\n/g, "").replace(/=[0-9A-F]?$/i, "");
    b = Uint8Array.from(s.replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), (c) => c.charCodeAt(0));
  }
  let t: string;
  try { t = new TextDecoder(p.charset).decode(b); } catch { t = dec.decode(b); }
  t = t.replace(/\uFFFD+$/, "");
  if (p.html) t = t.replace(/<(style|script|title|head)\b[\s\S]*?(<\/\1>|$)/gi, " ").replace(/<!--[\s\S]*?(-->|$)/g, " ").replace(/<[^>]*(>|$)/g, " ").replace(/&nbsp;|&zwnj;|&#8203;/gi, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
  return t.replace(/^>.*$/gm, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

/** Pictures written into the HTML as data become attached pictures, which every email program shows. */
export function liftPictures(html: string, id: () => string): { html: string; pictures: { cid: string; type: string; data: string }[] } {
  const pictures: { cid: string; type: string; data: string }[] = [];
  const out = html.replace(/(<img\b[^>]*?\ssrc=)(["'])data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)\2/gi, (_, pre, _q, type, data) => {
    let p = pictures.find((x) => x.data === data);
    if (!p) { p = { cid: id(), type: type.toLowerCase(), data }; pictures.push(p); }
    return `${pre}"cid:${p.cid}"`;
  });
  return { html: out, pictures };
}

export type FolderKind = "inbox" | "drafts" | "sent" | "archive" | "junk" | "trash" | "other";
export function folderKind(f: { path: string; specialUse?: string }): FolderKind {
  if (f.path.toUpperCase() === "INBOX") return "inbox";
  const u = (f.specialUse ?? "").toLowerCase().replace("\\", "");
  if (["drafts", "sent", "archive", "junk", "trash"].includes(u)) return u as FolderKind;
  const n = f.path.toLowerCase();
  if (n === "drafts") return "drafts";
  if (/^sent( items| messages)?$/.test(n)) return "sent";
  if (n === "archive") return "archive";
  if (n === "junk" || n === "spam") return "junk";
  if (/^(trash|deleted items)$/.test(n)) return "trash";
  return "other";
}

/** Which messages (counted from 1, oldest first) page p of a folder shows. */
export function pageRange(total: number, page: number, size: number): { from: number; to: number } | null {
  const to = total - page * size;
  return to < 1 ? null : { from: Math.max(1, to - size + 1), to };
}
