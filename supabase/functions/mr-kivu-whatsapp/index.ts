import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { chunks, digits, forWhatsApp, incoming, type InMsg, linkCode, sessionIdOf, guestHello, sha256, signatureOk } from "./wa.ts";

// Mr. Kivu on WhatsApp, for staff (20 Dec 2026).
//
// GET  : Meta's webhook check (hub.verify_token = WHATSAPP_VERIFY_TOKEN).
// POST from Meta (signed with WHATSAPP_APP_SECRET): each message from a
//      linked number is answered by the real Mr. Kivu (function mr-kivu),
//      asked AS that staff member through a short sign-in made for that one
//      question (10 minutes, then signed out), so his lookups see exactly what
//      that person may see, the daily limit applies and the question is in
//      the answers log (page "WhatsApp"). Files he makes come back as
//      WhatsApp documents. Unknown numbers get a "team only" reply.
// POST from Kivu Daily (signed-in user): {action: "status" | "start" | "unlink"}
//      to link a number: "start" gives a 6-digit code to send as "LINK 123456".
//
// Secrets: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET,
// WHATSAPP_VERIFY_TOKEN, WHATSAPP_NUMBER (shown to staff, e.g. 250788000000).
// Optional: WHATSAPP_REPLY_UNKNOWN=0 (say nothing to unlinked numbers; by default
// they get one cheeky hello a day and the chat is left to the Call Center),
// WHATSAPP_GRAPH_VERSION (default v23.0), KIVU_DAILY_URL
// (default https://kivu-daily.vercel.app). Off (503) until the first four are set.

const SECRET = (k: string) => Deno.env.get(k) || null;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const CODE_MINUTES = 15;
const SESSION_MINUTES = 10;

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// ---------------------------------------------------------------- WhatsApp out
const graph = () => `https://graph.facebook.com/${SECRET("WHATSAPP_GRAPH_VERSION") ?? "v23.0"}`;
async function wa(body: Record<string, unknown>) {
  const r = await fetch(`${graph()}/${SECRET("WHATSAPP_PHONE_NUMBER_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  if (!r.ok) console.error("mr-kivu-whatsapp send", r.status, (await r.text()).slice(0, 300));
  return r.ok;
}
const sendText = async (to: string, text: string) => { for (const part of chunks(text)) if (part.trim()) await wa({ to, type: "text", text: { body: part, preview_url: false } }); };
const sendDoc = (to: string, link: string, filename: string) => wa({ to, type: "document", document: { link, filename } });
// Blue ticks and "typing…" while he thinks (best effort).
const typing = (id: string) => wa({ status: "read", message_id: id, typing_indicator: { type: "text" } }).catch(() => false);

async function media(id: string): Promise<{ data: string; mime: string } | null> {
  const h = { Authorization: `Bearer ${SECRET("WHATSAPP_TOKEN")}` };
  const meta = await fetch(`${graph()}/${id}`, { headers: h }).then((r) => r.ok ? r.json() : null).catch(() => null);
  if (!meta?.url) return null;
  const bin = await fetch(meta.url, { headers: h }).then((r) => r.ok ? r.arrayBuffer() : null).catch(() => null);
  if (!bin || bin.byteLength > 5_000_000) return null;
  let s = "";
  const u = new Uint8Array(bin);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return { data: btoa(s), mime: String(meta.mime_type ?? "") };
}

// ---------------------------------------------------------------- asking as the person
// A sign-in for this one question: a magic link made and used here (no email
// is sent), marked as code-checked for 10 minutes so the database lets it
// read, then signed out. It can't do anything Mr. Kivu can't: he only reads.
async function askAs(userId: string, email: string, messages: { role: string; content: string }[], attachment: { media_type: string; data: string } | null): Promise<string> {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.properties?.hashed_token) throw new Error(`link: ${error?.message}`);
  const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: s, error: e2 } = await pub.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  const token = s?.session?.access_token;
  if (e2 || !token || s.user?.id !== userId) throw new Error(`session: ${e2?.message}`);
  const sid = sessionIdOf(token);
  const now = Date.now();
  if (sid) await admin.from("login_sessions").upsert({ session_id: sid, user_id: userId, verified_at: new Date(now).toISOString(), device: "shared", expires_at: new Date(now + SESSION_MINUTES * 60_000).toISOString() });
  try {
    const r = await fetch(`${url}/functions/v1/mr-kivu`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ messages, page: "WhatsApp", pageLabel: "WhatsApp", channel: "whatsapp", ...(attachment ? { attachment } : {}) }),
    });
    const text = await r.text();
    if (!r.ok) { try { return JSON.parse(text).error ?? "Sorry, I couldn't answer just now."; } catch { return "Sorry, I couldn't answer just now."; } }
    return text;
  } finally {
    if (sid) await admin.from("login_sessions").delete().eq("session_id", sid);
    await admin.auth.admin.signOut(token, "local").catch(() => null);
  }
}

// The last few WhatsApp questions and answers (2 hours), so follow-ups make sense.
async function history(userId: string) {
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data } = await admin.from("assistant_questions").select("question, answer").eq("user_id", userId).eq("page", "WhatsApp").gte("created_at", since).order("created_at", { ascending: false }).limit(5);
  return (data ?? []).reverse().filter((r) => r.answer).flatMap((r) => [{ role: "user", content: String(r.question).slice(0, 2000) }, { role: "assistant", content: String(r.answer).slice(0, 2000) }]);
}

async function handle(m: InMsg) {
  const first = await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: m.id });
  if (first.error) return; // already answered
  const to = m.from;

  // Linking: "LINK 123456" from the number to link.
  const code = linkCode(m.text);
  if (code) {
    const { data: waiting } = await admin.from("mr_kivu_whatsapp").select("profile_id, code_hash, code_expires_at").not("code_hash", "is", null).gt("code_expires_at", new Date().toISOString());
    let match: string | null = null;
    for (const w of waiting ?? []) if (w.code_hash === await sha256(`${w.profile_id}:${code}`)) match = w.profile_id;
    if (!match) return void await sendText(to, "That code isn't right or has expired. In Kivu Daily, open Mr. Kivu, tap \"WhatsApp\" and send the new code.");
    await admin.from("mr_kivu_whatsapp").update({ wa_phone: null }).eq("wa_phone", to).neq("profile_id", match); // a number belongs to one person
    await admin.from("mr_kivu_whatsapp").update({ wa_phone: to, code_hash: null, code_expires_at: null, linked_at: new Date().toISOString() }).eq("profile_id", match);
    const { data: p } = await admin.from("profiles").select("full_name").eq("id", match).maybeSingle();
    const first = String(p?.full_name ?? "").trim().split(/\s+/)[0];
    return void await sendText(to, `Linked! ${first ? `Hi ${first}, ` : ""}this WhatsApp is now connected to your Kivu Daily account. Ask me anything you'd ask me in Kivu Daily: drivers, payments, trips, how to do something, or "make me an Excel of…". 🚗`);
  }

  const { data: link } = await admin.from("mr_kivu_whatsapp").select("profile_id").eq("wa_phone", to).maybeSingle();
  // Not linked staff: the number is shared with the Call Center, so a rider or
  // driver gets one cheeky hello per Kigali day and the agents take it from there.
  if (!link) {
    if (SECRET("WHATSAPP_REPLY_UNKNOWN") === "0") return;
    const day = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
    const once = await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: `hello:${to}:${day}` });
    if (!once.error) await sendText(to, guestHello(Number(to.slice(-4)) + Number(day.slice(-2))));
    return;
  }
  const { data: p } = await admin.from("profiles").select("id, email, is_active").eq("id", link.profile_id).maybeSingle();
  if (!p?.email || p.is_active === false) return void await sendText(to, "This account can't use Mr. Kivu right now. Please ask Administration.");
  await admin.from("mr_kivu_whatsapp").update({ last_message_at: new Date().toISOString() }).eq("profile_id", p.id);

  let question = (m.text ?? m.caption ?? "").trim();
  let attachment: { media_type: string; data: string } | null = null;
  if (m.mediaId) {
    const ok = m.type === "image" || m.mime === "application/pdf";
    const file = ok ? await media(m.mediaId) : null;
    if (!file) return void await sendText(to, "I can read photos and PDFs up to about 5 MB. For anything else, please type your question.");
    attachment = { media_type: m.type === "image" ? (file.mime || m.mime || "image/jpeg") : "application/pdf", data: file.data };
    if (!question) question = "What is this? Help me with it.";
  }
  if (!question) return void await sendText(to, "I can read text, photos and PDFs. Voice notes and stickers are beyond me, I'm afraid. Please type your question. 🙂");

  void typing(m.id);
  const messages = [...await history(p.id), { role: "user", content: question.slice(0, 4000) }];
  let answer: string;
  try { answer = await askAs(p.id, p.email, messages, attachment); }
  catch (e) { console.error("mr-kivu-whatsapp ask", e); answer = "Sorry, I couldn't answer just now. Please try again in a minute."; }

  const out = forWhatsApp(answer, SECRET("KIVU_DAILY_URL") ?? "https://kivu-daily.vercel.app");
  if (out.forms) out.text += "\n\n_I filled in a form for you, but forms can only be saved in Kivu Daily: open Mr. Kivu there and ask me again._";
  await sendText(to, out.text || "Here you go:");
  for (const f of out.files) await sendDoc(to, f.url, f.name);
}

// ---------------------------------------------------------------- Kivu Daily: link a number
async function fromApp(req: Request, db: SupabaseClient): Promise<Response> {
  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const body = await req.json().catch(() => ({})) as { action?: string };
  const number = digits(SECRET("WHATSAPP_NUMBER"));
  const ready = !!(SECRET("WHATSAPP_TOKEN") && SECRET("WHATSAPP_PHONE_NUMBER_ID") && SECRET("WHATSAPP_APP_SECRET") && number);
  const { data: row } = await db.from("mr_kivu_whatsapp").select("wa_phone, linked_at").eq("profile_id", user.id).maybeSingle();
  const status = { ready, number: number || null, linked: !!row?.wa_phone, phone_end: row?.wa_phone ? row.wa_phone.slice(-3) : null, linked_at: row?.linked_at ?? null };
  if (body.action === "unlink") {
    await db.from("mr_kivu_whatsapp").update({ wa_phone: null, code_hash: null, code_expires_at: null, linked_at: null }).eq("profile_id", user.id);
    return json({ ...status, linked: false, phone_end: null });
  }
  if (body.action === "start") {
    if (!ready) return json({ ...status, error: "Mr. Kivu's WhatsApp number isn't connected yet. Administration is setting it up." }, 503);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    const expires = new Date(Date.now() + CODE_MINUTES * 60_000).toISOString();
    await db.from("mr_kivu_whatsapp").upsert({ profile_id: user.id, code_hash: await sha256(`${user.id}:${code}`), code_expires_at: expires });
    return json({ ...status, code, expires_at: expires, link: `https://wa.me/${number}?text=${encodeURIComponent(`LINK ${code}`)}` });
  }
  return json(status);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url);
  if (req.method === "GET") {
    const want = SECRET("WHATSAPP_VERIFY_TOKEN");
    if (want && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === want) return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
    return new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // Meta's webhook carries a signature; the app sends a user token instead.
  const sig = req.headers.get("x-hub-signature-256");
  if (!sig) return await fromApp(req, admin);

  const secret = SECRET("WHATSAPP_APP_SECRET");
  if (!secret || !SECRET("WHATSAPP_TOKEN") || !SECRET("WHATSAPP_PHONE_NUMBER_ID")) return json({ error: "not set up" }, 503);
  const raw = await req.text();
  if (!(await signatureOk(raw, sig, secret))) return json({ error: "bad signature" }, 401);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return json({ ok: true }); }
  // Answer Meta at once; Mr. Kivu replies in the background (he can take a minute).
  const work = Promise.all(incoming(payload as Record<string, unknown>).map((m) => handle(m).catch((e) => console.error("mr-kivu-whatsapp", e))));
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(work); else await work;
  return json({ ok: true });
});
