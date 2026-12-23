// Mail inside Kivu Daily: the person's own company mailbox on Purelymail
// (23 Dec 2026). Reads over IMAP, sends over SMTP; nothing from the mailbox is
// kept in the database, so Outlook and Kivu Daily always show the same mail.
// * Everyone reaches only their own mailbox: the account is looked up from the
//   caller's sign-in, never from what the app sends. That includes the MD.
// * The app password is encrypted with MAIL_KEY (a secret of this function).
// POST { action, ... } -> see the switch at the end.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ImapFlow } from "npm:imapflow@1.0.171";
import nodemailer from "npm:nodemailer@6.9.16";
import MailComposer from "npm:nodemailer@6.9.16/lib/mail-composer/index.js";
import { folderKind, fromB64, liftPictures, pageRange, parseAddresses, previewPart, previewText, readStructure, seal, unseal } from "./lib.ts";
import { LOGO } from "./logo.ts";
import { asSignature, signatureHtml, signatureText } from "./signature.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
/** An answer meant for the person, not a fault. */
class Say extends Error { constructor(message: string, readonly status = 400, readonly code?: string) { super(message); } }

const IMAP = { host: "imap.purelymail.com", port: 993, secure: true };
const SMTP = { host: "smtp.purelymail.com", port: 465, secure: true };
const DOMAINS = (Deno.env.get("MAIL_DOMAINS") ?? "kivuride.com").split(",").map((d) => d.trim().toLowerCase());
const MAX_ACCOUNTS = 6, PAGE = 40, MAX_TEXT = 1_500_000, MAX_INLINE = 1_500_000, MAX_FILE = 20_000_000, MAX_SEND = 10_000_000;

interface Account { id: string; profile_id: string; address: string; secret: string; signature: unknown }
interface Login { user: string; pass: string }
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function withImap<T>(login: Login, work: (c: Any) => Promise<T>): Promise<T> {
  const c: Any = new ImapFlow({ ...IMAP, auth: login, logger: false, connectionTimeout: 12_000, greetingTimeout: 12_000, socketTimeout: 45_000 });
  c.on("error", () => undefined);  // a dropped connection also fails the call below
  try { await c.connect(); } catch (e) {
    if ((e as Any).authenticationFailed) throw new Say("Purelymail did not accept the address or the app password.", 400, "MAIL_AUTH");
    throw new Say("The mail server could not be reached. Try again in a minute.", 502);
  }
  try { return await work(c); } finally { await c.logout().catch(() => c.close()); }
}
/** Runs work with a folder open. */
async function inFolder<T>(c: Any, folder: string, work: () => Promise<T>): Promise<T> {
  let lock: Any;
  try { lock = await c.getMailboxLock(folder); } catch { throw new Say("That folder does not exist any more.", 404); }
  try { return await work(); } finally { lock.release(); }
}
async function bytes(c: Any, uid: number, part: string, max: number): Promise<Uint8Array | null> {
  const d = await c.download(String(uid), part, { uid: true, maxBytes: max });
  if (!d?.content) return null;
  const chunks: Uint8Array[] = []; let n = 0;
  for await (const x of d.content) { chunks.push(x); n += x.length; }
  const out = new Uint8Array(n); let at = 0;
  for (const x of chunks) { out.set(x, at); at += x.length; }
  return out;
}
const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

const people = (l: Any) => ((l ?? []) as { name?: string; address?: string }[]).map((p) => ({ name: p.name ?? "", address: p.address ?? "" }));
const row = (m: Any) => ({
  uid: m.uid, subject: m.envelope?.subject ?? "", from: people(m.envelope?.from), to: people(m.envelope?.to),
  date: (m.envelope?.date ?? m.internalDate ?? null) as string | null, seen: m.flags?.has("\\Seen") ?? false, flagged: m.flags?.has("\\Flagged") ?? false,
  answered: m.flags?.has("\\Answered") ?? false, files: m.bodyStructure ? readStructure(m.bodyStructure).files.filter((f) => !f.cid).length : 0,
});

async function folders(c: Any) {
  const list: Any[] = await c.list({ statusQuery: { unseen: true, messages: true } });
  const order = ["inbox", "drafts", "sent", "archive", "junk", "trash", "other"];
  return list.filter((f) => !f.flags?.has("\\Noselect"))
    .map((f) => ({ path: f.path as string, name: f.name as string, kind: folderKind(f), unseen: f.status?.unseen ?? 0, total: f.status?.messages ?? 0 }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.path.localeCompare(b.path));
}
async function special(c: Any, kind: "sent" | "drafts" | "trash"): Promise<string> {
  const f = ((await c.list()) as Any[]).find((x) => folderKind(x) === kind);
  if (f) return f.path;
  const name = { sent: "Sent", drafts: "Drafts", trash: "Trash" }[kind];
  await c.mailboxCreate(name);
  return name;
}

const uidList = (v: unknown): string => {
  const l = (Array.isArray(v) ? v : [v]).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
  if (!l.length) throw new Say("Choose a message first.");
  return l.join(",");
};
const one = (v: unknown): number => Number(uidList([v]));

/** The first words of each message. Only a nicety: without them the list still works. */
async function previews(c: Any, rows: { uid: number; preview: string }[], shapes: Map<number, Any>) {
  const byPart = new Map<string, number[]>();
  const parts = new Map(rows.map((r) => [r.uid, shapes.get(r.uid) ? previewPart(shapes.get(r.uid)) : null]));
  for (const [uid, p] of parts) if (p) byPart.set(p.part, [...(byPart.get(p.part) ?? []), uid]);
  for (const [part, uids] of [...byPart].slice(0, 5)) {
    for await (const m of c.fetch(uids.join(","), { uid: true, bodyParts: [{ key: part, start: 0, maxLength: 1500 }] }, { uid: true })) {
      const raw = m.bodyParts ? [...m.bodyParts.values()][0] : null, r = rows.find((x) => x.uid === m.uid);
      if (raw && r) try { r.preview = previewText(raw, parts.get(m.uid)!); } catch { /* unreadable: no preview */ }
    }
  }
}

async function list(c: Any, b: Any) {
  const page = Math.max(0, Number(b.page) || 0), q = String(b.search ?? "").trim().slice(0, 200);
  return await inFolder(c, String(b.folder ?? "INBOX"), async () => {
    const want = { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true };
    let total = c.mailbox.exists as number; const out: (ReturnType<typeof row> & { preview: string })[] = [], shapes = new Map<number, Any>();
    const add = (m: Any) => { out.push({ ...row(m), preview: "" }); shapes.set(m.uid, m.bodyStructure); };
    if (q || b.unread || b.starred) {
      const found = ((await c.search({ ...(q ? { text: q } : {}), ...(b.unread ? { seen: false } : {}), ...(b.starred ? { flagged: true } : {}) }, { uid: true })) || []) as number[];
      total = found.length;
      const r = pageRange(total, page, PAGE);
      if (r) for await (const m of c.fetch(found.sort((x, y) => x - y).slice(r.from - 1, r.to).join(","), want, { uid: true })) add(m);
    } else {
      const r = pageRange(total, page, PAGE);
      if (r) for await (const m of c.fetch(`${r.from}:${r.to}`, want)) add(m);
    }
    await previews(c, out, shapes).catch(() => undefined);
    return { messages: out.sort((x, y) => y.uid - x.uid), total, page, more: (page + 1) * PAGE < total };
  });
}

async function read(c: Any, b: Any) {
  return await inFolder(c, String(b.folder), async () => {
    const uid = one(b.uid);
    const m = await c.fetchOne(String(uid), { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true, headers: ["references"] }, { uid: true });
    if (!m) throw new Say("That message is no longer in this folder.", 404);
    const s = readStructure(m.bodyStructure);
    const str = async (p: string | null) => { const x = p ? await bytes(c, uid, p, MAX_TEXT) : null; return x ? new TextDecoder().decode(x) : ""; };
    const text = await str(s.text); let html = await str(s.html); const shown = new Set<string>();
    // Pictures inside the message; anything on the internet stays blocked by the app.
    for (const f of s.files) {
      if (!f.cid || !/^image\/(png|jpe?g|gif|webp)$/.test(f.type) || f.size > MAX_INLINE || shown.size >= 10 || !html.includes(`cid:${f.cid}`)) continue;
      const x = await bytes(c, uid, f.part, MAX_INLINE);
      if (x) { html = html.split(`cid:${f.cid}`).join(`data:${f.type};base64,${b64(x)}`); shown.add(f.part); }
    }
    if (!m.flags?.has("\\Seen")) await c.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    const refs = new TextDecoder().decode(m.headers ?? new Uint8Array()).replace(/^references:/i, "").match(/<[^<>\s]+>/g) ?? [];
    return { ...row(m), seen: true, cc: people(m.envelope?.cc), bcc: people(m.envelope?.bcc), replyTo: people(m.envelope?.replyTo), messageId: m.envelope?.messageId ?? null, inReplyTo: m.envelope?.inReplyTo ?? null, references: refs.slice(-20), text, html, attachments: s.files.filter((f) => !shown.has(f.part)) };
  });
}

const BODY = "font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1f2937";
/** The app sends the written part and the quoted part; the signature is always built here. */
function build(a: Account, b: Any, draft: boolean) {
  const to = parseAddresses(b.to), cc = parseAddresses(b.cc), bcc = parseAddresses(b.bcc);
  const bad = [...to.bad, ...cc.bad, ...bcc.bad];
  if (!draft && bad.length) throw new Say(`This address doesn't look right: ${bad[0]}`);
  const n = to.ok.length + cc.ok.length + bcc.ok.length;
  if (!draft && !n) throw new Say("Add someone to send it to.");
  if (n > 50) throw new Say("That is more than 50 people. Send it in smaller groups.");
  const files = (Array.isArray(b.files) ? b.files : []) as { name?: string; type?: string; data?: string }[];
  const body = String(b.html ?? ""), quote = String(b.quote ?? "");
  if (files.reduce((s, f) => s + (f.data?.length ?? 0) * 0.75, 0) + body.length + quote.length > MAX_SEND) throw new Say("The files are more than 10 MB together. Send a link instead.");
  const id = (v: unknown) => (/^<[^<>\s]+>$/.test(String(v ?? "")) ? String(v) : undefined);
  const domain = a.address.split("@")[1], sig = asSignature(a.signature), signed = b.signed !== false && !!sig.name;
  // The parts are marked so a draft opens again as body, signature and quote.
  const lifted = liftPictures(`<div data-kivu="body" style="${BODY}">${body}</div>${quote ? `<div data-kivu="quote" style="${BODY};margin-top:24px">${quote}</div>` : ""}`, () => `${crypto.randomUUID()}@${domain}`);
  const at = lifted.html.indexOf('<div data-kivu="quote"');
  const first = at < 0 ? lifted.html : lifted.html.slice(0, at), rest = at < 0 ? "" : lifted.html.slice(at);
  const html = `<!doctype html><html><body>${first}${signed ? `<div data-kivu="signature" style="margin-top:24px">${signatureHtml(sig, a.address, `cid:logo@${domain}`)}</div>` : ""}${rest}</body></html>`;
  const text = [String(b.text ?? "").slice(0, 200_000).trimEnd(), ...(signed ? [signatureText(sig, a.address)] : []), ...(b.quoteText ? [String(b.quoteText).slice(0, 200_000)] : [])].join("\n\n");
  const picture = (cid: string, type: string, data: string, filename: string) => ({ filename, contentType: type, cid, contentDisposition: "inline", content: fromB64(data.replace(/\s/g, "")) as Any });
  return {
    from: { name: sig.name, address: a.address }, to: to.ok, cc: cc.ok, bcc: bcc.ok,
    subject: String(b.subject ?? "").replace(/[\r\n]+/g, " ").slice(0, 500), text, html,
    inReplyTo: id(b.inReplyTo), references: ((Array.isArray(b.references) ? b.references : []) as unknown[]).map(id).filter(Boolean).slice(-20) as string[],
    attachments: [
      ...(signed ? [picture(`logo@${domain}`, "image/png", LOGO, "kivu-ride.png")] : []),
      ...lifted.pictures.map((p, i) => picture(p.cid, p.type, p.data, `picture-${i + 1}.${p.type.split("/")[1]}`)),
      ...files.map((f) => ({ filename: String(f.name ?? "file").replace(/[\r\n/\\]/g, "_").slice(0, 200), contentType: /^[\w.+-]+\/[\w.+-]+$/.test(f.type ?? "") ? f.type : "application/octet-stream", content: fromB64(f.data ?? "") as Any })),
    ],
    date: new Date(), messageId: `<${crypto.randomUUID()}@${domain}>`,
  };
}
/** The message as it goes on the wire; keepBcc for our own copy (Sent, Drafts). */
function raw(mail: Any, keepBcc: boolean): Promise<Any> {
  const node = new (MailComposer as Any)({ ...mail, newline: "windows" }).compile();
  node.keepBcc = keepBcc;
  return new Promise((ok, no) => node.build((e: Error | null, m: Any) => (e ? no(e) : ok(m))));
}
async function dropDraft(c: Any, b: Any) {
  if (!b.draftUid) return;
  await inFolder(c, await special(c, "drafts"), () => c.messageDelete(String(one(b.draftUid)), { uid: true })).catch(() => undefined);
}

async function send(a: Account, login: Login, b: Any) {
  const mail = build(a, b, false);
  const smtp = nodemailer.createTransport({ ...SMTP, auth: login, connectionTimeout: 12_000, socketTimeout: 45_000 } as Any);
  let r: Any;
  try { r = await smtp.sendMail({ envelope: { from: a.address, to: [...mail.to, ...mail.cc, ...mail.bcc].map((p) => p.address) }, raw: await raw(mail, false) }); } catch (e) {
    const code = (e as Any).code, said = String((e as Any).response ?? "").slice(0, 200);
    console.error(`mail send: ${code}`);
    if (code === "EAUTH") throw new Say("Purelymail did not accept the app password.", 400, "MAIL_AUTH");
    if (code === "EENVELOPE" || code === "EMESSAGE") throw new Say(`The mail server refused it: ${said || "check the addresses"}`);
    throw new Say("It could not be sent. Check your Sent folder before trying again.", 502);
  }
  // Sent: from here nothing may look like a failure, or people send it twice.
  let saved = true;
  try {
    const copy = await raw(mail, true);
    await withImap(login, async (c) => {
      await c.append(await special(c, "sent"), copy, ["\\Seen"], mail.date);
      await dropDraft(c, b);
      if (b.replyTo?.folder && b.replyTo?.uid) await inFolder(c, String(b.replyTo.folder), () => c.messageFlagsAdd(String(one(b.replyTo.uid)), ["\\Answered"], { uid: true })).catch(() => undefined);
    });
  } catch { saved = false; }
  return { ok: true, saved, refused: (r.rejected ?? []) as string[] };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("MAIL_KEY") ?? "";
    const auth = req.headers.get("Authorization") ?? "";
    const mine = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const [{ data: { user } }, { data: open }] = await Promise.all([mine.auth.getUser(auth.replace(/^Bearer\s+/i, "")), mine.rpc("login_ok")]);
    // The code must have been entered on this sign-in, and the person still active.
    if (!user || open !== true) return json({ error: "Sign in first." }, 401);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
    const b: Any = await req.json().catch(() => ({}));
    const { data: found, error: accErr } = await admin.from("mail_accounts").select("*").eq("profile_id", user.id).order("connected_at");
    if (accErr) throw accErr;
    const all = (found ?? []) as Account[], a = b.account ? all.find((x) => x.id === b.account) : all[0];

    /** What Kivu Daily knows about the person, for a signature that is right from the start. */
    const suggested = async (address: string) => {
      if (/^(administration|admin|info)@/.test(address)) return asSignature({ name: "Kivu Ride — Administration", title: "Customer & Partner Support", phone: "+250799526171" });
      const [{ data: p }, { data: e }] = await Promise.all([
        admin.from("profiles").select("full_name, responsibility_label, department:departments(name)").eq("id", user.id).maybeSingle(),
        admin.from("payroll_employees").select("title, position, phone").eq("linked_profile_id", user.id).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ]) as Any[];
      return asSignature({ name: p?.full_name, title: p?.responsibility_label || e?.position || p?.department?.name, phone: e?.phone });
    };

    if (b.action === "status") {
      // Colleagues who use Mail here, to suggest while writing.
      const { data: team } = await admin.from("mail_accounts").select("address, signature").order("address");
      const seen = new Set<string>();
      return json({
        ready: !!key, domains: DOMAINS, accounts: all.map((x) => ({ id: x.id, address: x.address, signature: asSignature(x.signature) })),
        team: ((team ?? []) as Account[]).filter((x) => !seen.has(x.address) && seen.add(x.address)).map((x) => ({ address: x.address, name: asSignature(x.signature).name })),
      });
    }
    if (!key) throw new Say("Mail is not set up yet. Ask IT.", 503);

    if (b.action === "connect") {
      const address = String(b.address ?? "").trim().toLowerCase(), pass = String(b.password ?? "").trim();
      if (!DOMAINS.some((d) => address.endsWith(`@${d}`)) || parseAddresses(address).ok.length !== 1) throw new Say(`Use your company email, ending in @${DOMAINS[0]}.`);
      if (!pass) throw new Say("Paste the app password.");
      const known = all.find((x) => x.address === address);
      if (!known && all.length >= MAX_ACCOUNTS) throw new Say(`You can connect up to ${MAX_ACCOUNTS} mailboxes.`);
      await withImap({ user: address, pass }, () => Promise.resolve());
      const secret = await seal(pass, key, user.id);
      const { data: made, error } = known
        ? await admin.from("mail_accounts").update({ secret, connected_at: new Date().toISOString() }).eq("id", known.id).select("id").single()
        : await admin.from("mail_accounts").insert({ profile_id: user.id, address, secret, signature: await suggested(address) }).select("id").single();
      if (error) throw error;
      return json({ ok: true, id: made.id, fresh: !known });
    }
    if (!a) throw new Say("Connect your email first.", 400, "MAIL_NONE");
    if (b.action === "disconnect") { const { error } = await admin.from("mail_accounts").delete().eq("id", a.id).eq("profile_id", user.id); if (error) throw error; return json({ ok: true }); }
    if (b.action === "suggest") return json(await suggested(a.address));
    if (b.action === "signature") {
      const signature = asSignature(b.signature);
      if (!signature.name) throw new Say("Your name can't be empty.");
      const { error } = await admin.from("mail_accounts").update({ signature }).eq("id", a.id).eq("profile_id", user.id);
      if (error) throw error;
      return json({ ok: true });
    }

    let pass: string;
    try { pass = await unseal(a.secret, key, user.id); } catch { throw new Say("Connect your email again.", 400, "MAIL_AUTH"); }
    const login = { user: a.address, pass };
    switch (b.action) {
      case "open": return json(await withImap(login, async (c) => ({ folders: await folders(c), list: await list(c, b) })));
      case "list": return json(await withImap(login, (c) => list(c, b)));
      case "read": return json(await withImap(login, (c) => read(c, b)));
      case "send": return json(await send(a, login, b));
      case "draft": {
        const copy = await raw(build(a, b, true), true);
        return json(await withImap(login, async (c) => {
          const r = await c.append(await special(c, "drafts"), copy, ["\\Draft", "\\Seen"]);
          await dropDraft(c, b);
          return { ok: true, uid: r?.uid ?? null };
        }));
      }
      case "flag": {
        const flag = b.flag === "flagged" ? "\\Flagged" : "\\Seen", uids = uidList(b.uids);
        await withImap(login, (c) => inFolder(c, String(b.folder), () => (b.on ? c.messageFlagsAdd(uids, [flag], { uid: true }) : c.messageFlagsRemove(uids, [flag], { uid: true }))));
        return json({ ok: true });
      }
      case "move": case "delete": {
        const uids = uidList(b.uids), from = String(b.folder);
        await withImap(login, async (c) => {
          const trash = b.action === "delete" ? await special(c, "trash") : null;
          // Deleting moves to Trash; only from Trash itself, and only when asked, is it for ever.
          if (trash === from && b.forever !== true) throw new Say("It is already in Trash.");
          const ok = await inFolder(c, from, () => (trash === from ? c.messageDelete(uids, { uid: true }) : c.messageMove(uids, trash ?? String(b.to), { uid: true })));
          if (!ok) throw new Say("It could not be moved. Refresh and try again.");
        });
        return json({ ok: true });
      }
      case "folder": {
        const name = String(b.name ?? "").trim();
        if (!/^[^\\/%*"\r\n]{1,60}$/.test(name)) throw new Say("Choose a simple folder name.");
        const r: Any = await withImap(login, (c) => c.mailboxCreate(name));
        if (!r?.created) throw new Say("That folder already exists.");
        return json({ ok: true, path: r.path });
      }
      case "attachment": {
        const part = String(b.part ?? "");
        if (!/^\d+(\.\d+)*$/.test(part)) throw new Say("That file could not be found.", 404);
        const x = await withImap(login, (c) => inFolder(c, String(b.folder), () => bytes(c, one(b.uid), part, MAX_FILE + 1)));
        if (!x) throw new Say("That file could not be found.", 404);
        if (x.length > MAX_FILE) throw new Say("This file is over 20 MB. Open it in Outlook.");
        // Always as a file to save, never as a page.
        return new Response(x as Any, { headers: { ...cors, "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });
      }
      default: throw new Say("Unknown action.");
    }
  } catch (e) {
    if (e instanceof Say) return json({ error: e.message, code: e.code }, e.status);
    console.error("mail:", (e as Error).name, (e as Any).code ?? "", (e as Error).message?.slice(0, 200));  // never message contents
    return json({ error: "Something went wrong with the mail server. Try again." }, 500);
  }
});
