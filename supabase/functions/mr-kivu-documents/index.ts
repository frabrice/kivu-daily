import { createClient } from "jsr:@supabase/supabase-js@2";
import { runMakeDocument } from "../mr-kivu/documents-run.ts";
import { kigaliToday } from "../mr-kivu/lookups.ts";

// Draws one document for Mr. Kivu (../mr-kivu/documents.ts). On its own, not
// inside mr-kivu, because drawing a PDF takes a good part of the 2 seconds of
// computing a request may use: if one ever fails, the chat answer still
// arrives. Called by mr-kivu with the asker's own sign-in; everything is read
// as them.
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const { data: ok } = await db.rpc("login_ok"); // the sign-in code was entered
  if (ok !== true) return json({ error: "Sign in first." }, 401);
  const input = await req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "Nothing to make." }, 400);
  try {
    const store = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    return json(await runMakeDocument(input, db, store, user.id, kigaliToday(), Deno.env.get("APP_URL") || "https://kivu-daily.vercel.app"));
  } catch (e) {
    console.error("mr-kivu-documents:", input.kind, e);
    return json({ error: "failed" }, 500);
  }
});
