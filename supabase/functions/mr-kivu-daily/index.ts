import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { LINKABLE_PAGES, linkFromDraft } from "../_shared/taskLinks.ts";
import { HANDBOOK } from "../mr-kivu/handbook.ts";
import { Ctx, kigaliToday, runLookup } from "../mr-kivu/lookups.ts";
import { sweep } from "../mr-kivu/files-store.ts";

// Mr. Kivu's morning drafts (MD, 15 Dec 2026): every day at 06:00 Kigali
// (pg_cron, x-cron-secret) - or when the MD presses "Draft today's tasks" -
// he reads the live numbers (the same lookups he answers with, seeing
// everything), compares them with the work already on everyone's list,
// and drafts the tasks the team should do today. The drafts wait in
// mr_kivu_task_drafts until the MD approves (they become real tasks) or
// skips them. Nothing reaches the team without the MD.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const RULES = `You are Mr. Kivu, the helper inside Kivu Daily, the staff app of Kivu Ride (an electric ride-hailing and fleet company in Kigali, Rwanda). Every morning you read the business's live numbers and draft today's tasks for the team. Administration (MD) approves each draft before anyone sees it.

How to draft:
- Base every task on the numbers given below. Never invent a figure, a name or a problem.
- Each task is one clear action for one person, doable today, with the specifics in it (which drivers, which cars, how much, how many). Example: "Call Dominic Supervisor (RAK 239 L): he ignored 6 of 6 offers this week".
- Pick the right person from the team list: their department, job and duties. Use the handbook to know who does what. Give Administration only what only Administration can do (approvals, decisions, people matters).
- Do not repeat work already on someone's list today (their open tasks, including the smart tasks Kivu Daily makes automatically: payments to check, drivers to call online, company trips to verify and so on). Draft what those miss: patterns, people falling behind, things not improving, follow-ups.
- Lateness, low task completion or poor numbers of a staff member go to Administration as a task to talk with them, never to the person themselves.
- Prefer fewer, important tasks: at most 12 in all and at most 3 per person. If nothing needs doing, return no tasks.
- Title: short and direct, at most 100 characters, in English. Why: one or two sentences with the numbers behind it.
- Priority "high" only when money, safety or a driver being off the road is at stake today.
- Link: the Kivu Daily page where the task is done, so the person opens it with one button. Pick it from the pages below; fill in an id only when that exact id is in the numbers you were given, otherwise use the page without an id. Leave it empty when no page fits (a phone call or a talk). Link label: the button's words, at most 40 characters, starting with a verb (e.g. "Open Payroll runs", "Open Jean's line").

Pages:
${LINKABLE_PAGES.map((p) => `- ${p.path}: ${p.what}`).join("\n")}`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["tasks"],
  properties: {
    tasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["person_id", "title", "why", "priority", "link_path", "link_label"],
        properties: {
          person_id: { type: "string", description: "The id of the person from the team list." },
          title: { type: "string" },
          why: { type: "string" },
          priority: { type: "string", enum: ["normal", "high"] },
          link_path: { type: "string", description: "The page where the task is done, from the list; empty when none fits." },
          link_label: { type: "string", description: "The button's words; empty when there is no link." },
        },
      },
    },
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const cronSecret = Deno.env.get("NOTIFICATIONS_CRON_SECRET");
  const fromCron = !!cronSecret && req.headers.get("x-cron-secret") === cronSecret;
  const body = await req.json().catch(() => ({})) as { again?: boolean };

  // Without the cron secret, only the MD may ask for drafts.
  if (!fromCron) {
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
    const { data: md } = await asUser.rpc("is_managing_director");
    if (md !== true) return json({ error: "Only Administration can ask Mr. Kivu for today's tasks." }, 403);
  }

  // Every morning: delete the PDF and Excel files Mr. Kivu made more than a day ago.
  if (fromCron) await sweep(db, null).then((n) => n && console.log("mr-kivu-daily: old files deleted", n)).catch((e) => console.error("mr-kivu-daily sweep", e));

  const today = kigaliToday();
  const { data: existing } = await db.from("mr_kivu_task_drafts").select("id, status").eq("day", today);
  if ((existing ?? []).length && !body.again) return json({ ok: true, skipped: "Today's drafts are already made.", drafts: existing!.length });
  // "Draft again": the undecided drafts make way for new ones.
  if (body.again) await db.from("mr_kivu_task_drafts").delete().eq("day", today).eq("status", "draft");

  const { data: mdRow } = await db.from("profiles").select("id").eq("role", "managing_director").eq("is_active", true).limit(1).maybeSingle();
  const ctx: Ctx = { db, userId: mdRow?.id ?? "", today, all: true };

  // The numbers: the same lookups Mr. Kivu answers with.
  const look = async (name: string, input: Record<string, unknown> = {}) => {
    try { return await runLookup(name, input, ctx); } catch (e) { console.error("mr-kivu-daily lookup", name, e); return { error: "lookup failed" }; }
  };
  const [overview, week, drivers, staff, invoices, fines, shifts] = await Promise.all([
    look("overview"), look("week_overview"), look("driver_performance", { days: 7 }), look("staff_performance", { days: 7 }),
    look("unpaid_invoices"), look("fines", { unpaid_only: true }), look("shifts"),
  ]);

  // Who is on the team, and what is already on their list today.
  const [{ data: people }, { data: depts }, { data: duties }, { data: open }] = await Promise.all([
    db.from("profiles").select("id, full_name, role, department_id, responsibility_label").eq("is_active", true).is("terminated_at", null),
    db.from("departments").select("id, name"),
    db.from("responsibilities").select("label, profile_id"),
    db.from("tasks").select("user_id, title, smart_key").eq("date", today).eq("completed", false),
  ]);
  const dept = new Map((depts ?? []).map((d) => [d.id, d.name]));
  const team = (people ?? []).map((p) => ({
    id: p.id, name: p.full_name, department: p.role === "managing_director" ? "Managing Director" : dept.get(p.department_id) ?? null,
    job: p.responsibility_label ?? undefined, duties: (duties ?? []).filter((d) => d.profile_id === p.id).map((d) => d.label),
    open_tasks_today: (open ?? []).filter((t) => t.user_id === p.id).map((t) => (t.smart_key ? `${t.title} (automatic)` : t.title)).slice(0, 15),
  }));
  const ids = new Set(team.map((t) => t.id));

  const data = { today, team, overview, this_week: week, drivers_last_7_days: drivers, staff_last_7_days: staff, unpaid_company_invoices: invoices, unpaid_fines: fines, call_center_shifts: shifts };

  const client = new Anthropic();
  let drafts: { person_id: string; title: string; why: string; priority: "normal" | "high"; link_path?: string; link_label?: string }[] = [];
  try {
    const stream = client.beta.messages.stream({
      model: "claude-opus-5-5",
      max_tokens: 6000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: [
        { type: "text", text: `${RULES}\n\n<handbook>\n${HANDBOOK}\n</handbook>`, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: `Today's numbers, as JSON:\n\n${JSON.stringify(data)}\n\nDraft today's tasks.` }],
    } as unknown as Parameters<typeof client.beta.messages.stream>[0]);
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new Error("refused");
    const text = msg.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
    const parsed = JSON.parse(text) as { tasks: typeof drafts };
    drafts = (parsed.tasks ?? []).filter((t) => ids.has(t.person_id) && t.title?.trim()).slice(0, 12);
    console.log("mr-kivu-daily", today, "drafts", drafts.length, "usage", JSON.stringify(msg.usage));
  } catch (e) {
    console.error("mr-kivu-daily", e);
    return json({ error: "Mr. Kivu could not draft today's tasks. Try again in a few minutes." }, 502);
  }

  if (drafts.length) {
    const { error } = await db.from("mr_kivu_task_drafts").insert(drafts.map((t) => ({
      day: today, user_id: t.person_id, title: t.title.trim().slice(0, 160), why: t.why?.trim() || null, priority: t.priority === "high" ? "high" : "normal",
      ...linkFromDraft(t.link_path, t.link_label),
    })));
    if (error) { console.error("mr-kivu-daily insert", error); return json({ error: error.message }, 500); }
  }
  return json({ ok: true, drafts: drafts.length });
});
