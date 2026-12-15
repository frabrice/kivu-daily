// Forgot password (MD, 6 Dec 2026). POST { email, redirect_to }
// Emails a link to choose a new password, from Kivu Daily's own address.
// It answers the same whether or not the email has an account, so nobody can
// use it to find out who works here.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendWithResend, wrapEmail } from "../_shared/email.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const DONE = { ok: true, message: "If that email has a Kivu Daily account, a link to choose a new password is on its way." };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const { email, redirect_to } = await req.json().catch(() => ({}));
    const addr = String(email ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) return json({ error: "Type a valid email." }, 400);

    const appUrl = (Deno.env.get("APP_URL") || "https://kivu-daily.vercel.app").replace(/\/$/, "");
    // Only send people back to Kivu Daily itself (or a local copy while building
    // it): the exact address, so a look-alike site can never receive the link.
    const origin = (() => { try { return new URL(String(redirect_to)).origin; } catch { return ""; } })();
    const back = typeof redirect_to === "string" && (origin === new URL(appUrl).origin || /^http:\/\/localhost:\d+$/.test(origin)) ? redirect_to : `${appUrl}/`;

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: prof } = await admin.from("profiles").select("id, full_name, is_active").ilike("email", addr).maybeSingle();
    if (!prof || prof.is_active === false) return json(DONE);

    // At most 3 links an hour per person.
    const { data: recent } = await admin.from("password_reset_requests").select("id").eq("profile_id", prof.id).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((recent?.length ?? 0) >= 3) return json(DONE);
    await admin.from("password_reset_requests").insert({ profile_id: prof.id });

    const { data: link, error } = await admin.auth.admin.generateLink({ type: "recovery", email: addr, options: { redirectTo: back } });
    if (error || !link?.properties?.action_link) { console.error(error); return json(DONE); }

    const first = (prof.full_name ?? "").trim().split(" ").slice(-1)[0] || "there";
    const href = link.properties.action_link;
    const html = wrapEmail(`
      <p style="margin:0 0 12px;font-size:15px;color:#141B26">Hello ${first},</p>
      <p style="margin:0 0 20px;font-size:15px;color:#374151">Someone asked to choose a new password for your Kivu Daily account. If it was you, press the button. The link works once, for one hour.</p>
      <p style="margin:0 0 22px"><a href="${href}" style="display:inline-block;background:#517A4F;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px">Choose a new password</a></p>
      <p style="margin:0;font-size:13px;color:#6B7280">If it wasn't you, ignore this email: your password stays the same.</p>`, { preheader: "Choose a new password for Kivu Daily" });
    await sendWithResend(addr, "Choose a new password for Kivu Daily", html, `Choose a new password for Kivu Daily: ${href}\nThe link works once, for one hour. If it wasn't you, ignore this email.`);
    return json(DONE);
  } catch (e) {
    console.error(e);
    return json(DONE);
  }
});
