// Six-digit code at every sign-in (MD, 6 Dec 2026): by SMS to the person's
// confirmed phone, or by email when they have none, when the SMS fails, or
// when they ask for it (via: 'email') (23 Dec 2026).
// POST { action: 'send' }            -> emails a new code for this sign-in
// POST { action: 'verify', code, device: 'own' | 'shared' }
//                                    -> marks this sign-in as verified: 30 days
//                                       on an own device, 12 hours on a shared one
// POST { action: 'send' | 'verify', purpose: 'confirm' }
//                                    -> a code to confirm a sensitive action on a
//                                       sign-in already verified (17 Dec 2026)
// POST { action: 'phone-start', phone }  -> sends a code to a new phone
// POST { action: 'phone-verify', code }  -> that phone now gets the codes
// POST { action: 'phone-remove' }        -> codes go to email again
//   (these three need an open sign-in and a code typed in the last 15 minutes,
//   so a stolen password alone can never move the codes to another phone)
// The caller must be signed in with a password; the sign-in (session) is
// read from their token, so a code only ever opens the sign-in it was sent to.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendWithResend, wrapEmail } from "../_shared/email.ts";
import { normalizePhone, phoneEnd, sendSms } from "../_shared/sms.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const CODE_MINUTES = 10, MAX_TRIES = 5, MAX_SENDS = 5, SEND_WINDOW_MIN = 15;
const OWN_DAYS = 30, SHARED_HOURS = 12;

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function sessionIdOf(token: string): string | null {
  try {
    const p = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p + "=".repeat((4 - (p.length % 4)) % 4))).session_id ?? null;
  } catch { return null; }
}
function sixDigits() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0] % 1_000_000).padStart(6, "0");
}

/** The person always hears by email when their codes move to another phone. */
async function phoneChanged(email: string, phone: string | null) {
  const text = phone ? `Your Kivu Daily codes now go by SMS to the phone ending ${phone.slice(-3)}.` : "Your Kivu Daily codes now go to this email again.";
  await sendWithResend(email, "Your Kivu Daily codes", wrapEmail(`
    <p style="margin:0 0 12px;font-size:15px;color:#141B26">${text}</p>
    <p style="margin:0;font-size:13px;color:#6B7280">If you did not change this, change your password now and tell Administration.</p>`), `${text} If you did not change this, change your password now and tell Administration.`).catch(() => undefined);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization") ?? "";
    const token = auth.replace(/^Bearer\s+/i, "");
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user } } = await userClient.auth.getUser(token);
    const sessionId = sessionIdOf(token);
    if (!user || !sessionId) return json({ error: "Sign in first." }, 401);

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { action, code, device, purpose, via, phone } = await req.json().catch(() => ({}));
    const phoneSetup = String(action ?? "").startsWith("phone-");
    const confirming = purpose === "confirm" && !phoneSetup;
    const kind = phoneSetup ? "phone" : confirming ? "confirm" : "login";
    if (confirming || phoneSetup) {
      // Only a sign-in that is already open can confirm an action or change the phone.
      const { data: open } = await admin.from("login_sessions").select("expires_at, confirmed_at, verified_at").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle();
      if (!open || (open.expires_at && new Date(open.expires_at).getTime() < Date.now())) return json({ error: "Sign in again first." }, 401);
      const fresh = new Date(open.confirmed_at ?? open.verified_at).getTime() > Date.now() - 15 * 60_000;
      if (phoneSetup && action !== "phone-verify" && !fresh) return json({ error: "For this, enter a new code.", code: "KD002" }, 400);
    }

    if (action === "phone-remove") {
      const { error } = await admin.from("login_phones").delete().eq("profile_id", user.id);
      if (error) return json({ error: "Could not remove the phone." }, 500);
      await phoneChanged(user.email!, null);
      return json({ ok: true });
    }

    if (action === "send" || action === "phone-start") {
      const newPhone = phoneSetup ? normalizePhone(phone) : null;
      if (phoneSetup && !newPhone) return json({ error: "That phone number doesn't look right. Example: 0788 123 456." }, 400);
      const since = new Date(Date.now() - SEND_WINDOW_MIN * 60_000).toISOString();
      const { count } = await admin.from("login_codes").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
      if ((count ?? 0) >= MAX_SENDS) return json({ error: `Too many codes. Wait ${SEND_WINDOW_MIN} minutes and try again.` }, 429);
      const { data: prof } = await admin.from("profiles").select("full_name, is_active").eq("id", user.id).maybeSingle();
      if (prof && prof.is_active === false) return json({ error: "This account is no longer active." }, 403);

      const c = sixDigits();
      // Older codes for this sign-in stop working.
      await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("user_id", user.id).eq("session_id", sessionId).eq("purpose", kind).is("used_at", null);
      const { error: insErr } = await admin.from("login_codes").insert({
        user_id: user.id, session_id: sessionId, purpose: kind, phone: newPhone, code_hash: await sha256(`${user.id}:${c}`),
        expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
      });
      if (insErr) return json({ error: "Could not create a code." }, 500);

      const { data: known } = phoneSetup || via === "email" ? { data: null } : await admin.from("login_phones").select("phone").eq("profile_id", user.id).maybeSingle();
      const to = newPhone ?? known?.phone ?? null;
      if (to) {
        const why = phoneSetup ? "to use this phone for Kivu Daily" : confirming ? "to confirm an action in Kivu Daily" : "to enter Kivu Daily";
        if (await sendSms(to, `${c} is your code ${why}. It works for ${CODE_MINUTES} minutes. Never share it.`)) return json({ ok: true, minutes: CODE_MINUTES, channel: "sms", to: phoneEnd(to) });
        if (phoneSetup) return json({ error: "The SMS could not be sent. Check the number and try again." }, 502);
        // The SMS failed: the same code goes by email, so nobody is locked out.
      }

      const first = (prof?.full_name ?? "").trim().split(" ").slice(-1)[0] || "there";
      const html = wrapEmail(`
        <p style="margin:0 0 12px;font-size:15px;color:#141B26">Hello ${first},</p>
        <p style="margin:0 0 18px;font-size:15px;color:#374151">${confirming ? "Your code to confirm an action in Kivu Daily:" : "Your code to enter Kivu Daily:"}</p>
        <p style="margin:0 0 18px;font-size:34px;font-weight:700;letter-spacing:10px;color:#141B26;font-family:'JetBrains Mono',Menlo,monospace">${c}</p>
        <p style="margin:0 0 8px;font-size:13px;color:#6B7280">It works for ${CODE_MINUTES} minutes, for this sign-in only.</p>
        <p style="margin:0;font-size:13px;color:#6B7280">${confirming ? "If you did not just ask for it, tell Administration." : "If you did not just sign in, someone has your password: change it now and tell Administration."}</p>`, { preheader: `Your Kivu Daily code is ${c}` });
      const sent = await sendWithResend(user.email!, `${c} is your Kivu Daily code`, html, `Your Kivu Daily code: ${c}. It works for ${CODE_MINUTES} minutes. ${confirming ? "If you did not just ask for it, tell Administration." : "If you did not just sign in, change your password and tell Administration."}`);
      if (!sent.success) return json({ error: "The email could not be sent. Try again in a minute." }, 502);
      return json({ ok: true, minutes: CODE_MINUTES, channel: "email", hasPhone: !!to || (via === "email"), smsFailed: !!to });
    }

    if (action === "verify" || action === "phone-verify") {
      const clean = String(code ?? "").replace(/\D/g, "");
      if (clean.length !== 6) return json({ error: "Type the 6 digits of the code." }, 400);
      const { data: row } = await admin.from("login_codes").select("id, code_hash, expires_at, attempts, phone")
        .eq("user_id", user.id).eq("session_id", sessionId).eq("purpose", kind).is("used_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!row) return json({ error: "No code is waiting. Send a new one." }, 400);
      if (new Date(row.expires_at).getTime() < Date.now()) return json({ error: "That code has expired. Send a new one." }, 400);
      if (row.attempts >= MAX_TRIES) return json({ error: "Too many wrong tries. Send a new code." }, 429);
      if (row.code_hash !== await sha256(`${user.id}:${clean}`)) {
        await admin.from("login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
        const left = MAX_TRIES - row.attempts - 1;
        return json({ error: left > 0 ? `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong tries. Send a new code." }, 400);
      }
      await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id);
      const now = new Date();
      if (phoneSetup) {
        const { error } = await admin.from("login_phones").upsert({ profile_id: user.id, phone: row.phone, verified_at: now.toISOString() });
        if (error) return json({ error: "Could not save the phone." }, 500);
        await phoneChanged(user.email!, row.phone);
        return json({ ok: true, to: phoneEnd(row.phone) });
      }
      const { error: upErr } = confirming
        ? await admin.from("login_sessions").update({ confirmed_at: now.toISOString() }).eq("session_id", sessionId).eq("user_id", user.id)
        : await admin.from("login_sessions").upsert({
          session_id: sessionId, user_id: user.id, verified_at: now.toISOString(), confirmed_at: now.toISOString(),
          device: device === "shared" ? "shared" : "own",
          expires_at: new Date(now.getTime() + (device === "shared" ? SHARED_HOURS * 3600_000 : OWN_DAYS * 86400_000)).toISOString(),
        });
      if (upErr) return json({ error: "Could not finish signing in." }, 500);
      await admin.rpc("login_cleanup");
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong." }, 500);
  }
});
