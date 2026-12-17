// Tahura developer portal (IT & Product → Tahura developer portal).
//
// Two locks: an IT login (is_it_member) AND the portal code (DEVELOPER_PORTAL_CODE).
// A right code gives an 8-hour portal pass, signed here; 5 wrong codes lock that
// person out for 15 minutes. With the pass, this function serves the API guide and
// forwards key and webhook changes to Tahura's api-admin function with the shared
// TAHURA_API_ADMIN_SECRET. No Tahura secret ever reaches the browser.
//
// Function secrets: DEVELOPER_PORTAL_CODE, TAHURA_API_ADMIN_SECRET,
// optional TAHURA_API_ADMIN_URL (defaults to Tahura's project).
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { API_GUIDE } from "./docs.ts";

const CODE = Deno.env.get("DEVELOPER_PORTAL_CODE")?.trim() || "";
const ADMIN_SECRET = Deno.env.get("TAHURA_API_ADMIN_SECRET")?.trim() || "";
const ADMIN_URL = Deno.env.get("TAHURA_API_ADMIN_URL")?.trim() || "https://htzhwvthtcqudnxbsozd.supabase.co/functions/v1/api-admin";
const PASS_HOURS = 8;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const FORWARD = new Set(["overview", "create_partner", "set_partner_active", "create_key", "revoke_key", "add_webhook",
  "rotate_webhook_secret", "set_webhook_active", "delete_webhook", "test_webhook", "dispatch",
  "set_partner_options", "set_cancellation_policy", "settlements"]);

const ORIGINS = ["https://kivu-daily.app", "https://www.kivu-daily.app", "https://kivu-daily.vercel.app"];
function cors(req: Request) {
  const o = req.headers.get("Origin") || "";
  const ok = ORIGINS.includes(o) || /^https:\/\/kivu-daily-[a-z0-9-]+\.vercel\.app$/.test(o) || /^http:\/\/localhost:\d+$/.test(o);
  return {
    "Access-Control-Allow-Origin": ok ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Portal-Pass",
    "Vary": "Origin",
  };
}

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(message: string): Promise<string> {
  // Changing the code or the shared secret ends every pass.
  const key = await crypto.subtle.importKey("raw", enc.encode(`${ADMIN_SECRET}|${CODE}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message))));
}
function sameText(a: string, b: string) {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
async function makePass(uid: string) {
  const exp = Math.floor(Date.now() / 1000) + PASS_HOURS * 3600;
  const body = `${uid}.${exp}`;
  return { pass: `${body}.${await hmac(body)}`, expires_at: new Date(exp * 1000).toISOString() };
}
async function passOk(pass: string, uid: string) {
  const [u, exp, sig] = pass.split(".");
  if (!u || !exp || !sig || u !== uid || Number(exp) < Date.now() / 1000) return false;
  return sameText(sig, await hmac(`${u}.${exp}`));
}

Deno.serve(async (req) => {
  const headers = { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: auth } = await user.auth.getUser();
  const { data: member } = await user.rpc("is_it_member");
  if (!auth?.user || member !== true) return json({ error: "Only IT can open the developer portal" }, 403);
  if (!CODE || !ADMIN_SECRET) return json({ error: "The developer portal is not set up yet: Administration must add its code and the Tahura secret." }, 503);
  const uid = auth.user.id;
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const log = (action: string, detail: Record<string, unknown> = {}, ok = true) =>
    db.from("developer_portal_log").insert({ profile_id: uid, action, detail, ok }).then(() => {});

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = String(body.action || "");

  if (action === "unlock") {
    const { data: a } = await db.from("developer_portal_attempts").select("failures, locked_until").eq("profile_id", uid).maybeSingle();
    if (a?.locked_until && new Date(a.locked_until) > new Date()) {
      return json({ error: `Too many wrong codes. Try again after ${new Date(a.locked_until).toLocaleTimeString("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", minute: "2-digit" })}.` }, 429);
    }
    if (!sameText(String(body.code ?? "").trim(), CODE)) {
      const failures = (a?.failures ?? 0) + 1;
      const locked = failures >= MAX_FAILURES;
      await db.from("developer_portal_attempts").upsert({
        profile_id: uid, failures: locked ? 0 : failures, last_failure_at: new Date().toISOString(),
        locked_until: locked ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
      });
      log("unlock", { failures }, false);
      return json({ error: locked ? `Wrong code. The portal is locked for ${LOCK_MINUTES} minutes.` : `Wrong code. ${MAX_FAILURES - failures} tries left.` }, 401);
    }
    await db.from("developer_portal_attempts").upsert({ profile_id: uid, failures: 0, locked_until: null, last_unlock_at: new Date().toISOString() });
    log("unlock");
    return json(await makePass(uid));
  }

  if (!(await passOk(req.headers.get("X-Portal-Pass") || "", uid))) return json({ error: "locked" }, 401);

  if (action === "guide") return json({ markdown: API_GUIDE, base_url: ADMIN_URL.replace(/api-admin$/, "api-v1") });

  if (action === "history") {
    const { data } = await db.from("developer_portal_log").select("action, detail, ok, created_at, profiles(full_name)")
      .neq("action", "unlock").order("id", { ascending: false }).limit(40);
    return json({ history: data ?? [] });
  }

  if (!FORWARD.has(action)) return json({ error: "Unknown action" }, 400);
  const { data: me } = await db.from("profiles").select("full_name").eq("id", uid).maybeSingle();
  try {
    const res = await fetch(ADMIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Secret": ADMIN_SECRET, "X-Admin-Actor": `${me?.full_name || "IT"} (Kivu Daily)` },
      body: JSON.stringify({ ...body, action }),
      signal: AbortSignal.timeout(15000),
    });
    const out = await res.json().catch(() => ({ error: "Tahura sent an answer we could not read" }));
    if (action !== "overview") {
      // Record what changed, never the secrets that came back.
      const detail: Record<string, unknown> = {};
      for (const k of ["partner_id", "key_id", "webhook_id", "mode", "label", "name", "url", "active"]) if (k in body) detail[k] = body[k];
      log(action, detail, res.ok);
    }
    return json(out, res.status);
  } catch {
    return json({ error: "Could not reach Tahura. Try again in a minute." }, 502);
  }
});
