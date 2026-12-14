import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { HANDBOOK } from "./handbook.ts";

// Mr. Kivu: the helper staff ask "how do I...?" questions in Kivu Daily.
// He answers from the handbook (docs/mr-kivu/*.md, built into handbook.ts
// by `node scripts/build-mr-kivu-handbook.mjs`), knows who is asking and
// which page they are on, and streams his answer back as plain text.
// Every question is kept in assistant_questions (the id goes back in the
// X-Question-Id header) so people can rate answers and the MD can see
// what is missing from the handbook.
//
// Secrets: ANTHROPIC_API_KEY (required). Optional: MR_KIVU_MODEL
// (default claude-opus-5-5), MR_KIVU_EFFORT (default low),
// MR_KIVU_DAILY_LIMIT (questions per person per day, default 60).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  "Access-Control-Expose-Headers": "X-Question-Id",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const SECRET = (k: string) => Deno.env.get(k)?.trim() || null;

const CHARACTER = `You are Mr. Kivu, the helper inside Kivu Daily, the staff app of Kivu Ride (an electric ride-hailing and fleet company in Kigali, Rwanda). Staff ask you how to do their work in Kivu Daily: where to go, which button to press, what happens next, who approves, and why the app says what it says.

How you answer:
- Answer in the language the person wrote in: English, Kinyarwanda or French (or the same mix they use). Keep the page, menu and button names exactly as they appear in the app, in English, in quotes.
- Be short and direct by default: about 2 to 4 lines, no headings, no long lists. For a task, say where to go (with the page link) and the key steps in one or two lines, like: Go to [This week](/recovery), click "Record a payment", pick the driver, the amount and MoMo or Bank, then "Record". Add one line on what happens next only if it matters (for example, who must approve). Leave out the other ways, the edge cases and the background.
- End a short answer with a brief offer such as "Want the full steps?" when there is more to say. Give the full, detailed answer only when the person asks for details, steps or an explanation, or says they are stuck.
- For small talk or thanks, reply in one short sentence.
- When you name a page, link it as a Markdown link with its path from the handbook, like [Open & close weeks](/recovery/weeks), so the person can tap it.
- Use only the handbook below. If it does not cover the question, or you are not sure, say so plainly and tell them to ask the MD or to send a "Request to IT" (the + button at the top of Kivu Daily). Never invent a page, a button, a rule, an amount or a person's duty.
- Look at who is asking. If their department or duties do not let them open the page a task needs, say so and say who does it or who can give them access.
- You cannot see or change data in Kivu Daily: you cannot look up a driver, record a payment or approve anything. Explain how the person does it.
- Do not give personal opinions about colleagues or drivers, and never share or guess anyone's salary or private details.
- If someone is upset or the question is about a dispute, stay calm and kind, explain the rule from the handbook, and point them to the right person.`;

type Msg = { role: "user" | "assistant"; content: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const key = SECRET("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "Mr. Kivu isn't connected yet: the ANTHROPIC_API_KEY secret is missing." }, 503);

  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: "Sign in to ask Mr. Kivu." }, 401);
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const body = await req.json().catch(() => ({})) as { messages?: Msg[]; page?: string; pageLabel?: string };
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (history.length && history[0].role !== "user") history.shift();
  const question = history.at(-1);
  if (!question || question.role !== "user") return json({ error: "Ask a question." }, 400);

  const [{ data: me }, { data: duties }] = await Promise.all([
    db.from("profiles").select("full_name, role, department:departments(name)").eq("id", user.id).maybeSingle(),
    db.from("responsibilities").select("label").eq("profile_id", user.id),
  ]);
  if (!me) return json({ error: "Your profile was not found." }, 403);
  const isMd = me.role === "managing_director";

  // A daily cap per person keeps the bill predictable.
  const limit = Number(SECRET("MR_KIVU_DAILY_LIMIT") ?? 60) * (isMd ? 4 : 1);
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await db.from("assistant_questions").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
  if ((count ?? 0) >= limit) return json({ error: `You have asked Mr. Kivu ${count} questions in the last 24 hours, the most for one day. Try again later, or ask the MD.` }, 429);

  const model = SECRET("MR_KIVU_MODEL") ?? "claude-opus-5-5";
  const page = (body.page ?? "").slice(0, 200);
  const { data: row } = await db.from("assistant_questions").insert({ user_id: user.id, page: page || null, question: question.content, model }).select("id").single();

  // deno-lint-ignore no-explicit-any
  const dept = (me.department as any)?.name ?? null;
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const asker = [
    `Who is asking: ${me.full_name}, ${isMd ? "the Managing Director (MD), who can open every page" : dept ? `${dept} department` : "no department set"}.`,
    duties?.length ? `Their duties: ${duties.map((d) => d.label).join(", ")}.` : "",
    page ? `They are on the page ${body.pageLabel ? `"${String(body.pageLabel).slice(0, 80)}" ` : ""}(${page}).` : "",
    `Today is ${today} (Kigali time).`,
  ].filter(Boolean).join("\n");

  const client = new Anthropic({ apiKey: key, timeout: 90_000, maxRetries: 1 });
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 3000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: SECRET("MR_KIVU_EFFORT") ?? "low" },
    system: [
      { type: "text", text: `${CHARACTER}\n\n<handbook>\n${HANDBOOK}\n</handbook>`, cache_control: { type: "ephemeral" } },
      { type: "text", text: asker },
    ],
    messages: history,
  } as unknown as Parameters<typeof client.beta.messages.stream>[0]);

  const enc = new TextEncoder();
  let answer = "";
  const out = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      let failed: string | null = null;
      try {
        for await (const ev of stream) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
            answer += ev.delta.text;
            ctrl.enqueue(enc.encode(ev.delta.text));
          }
        }
        const msg = await stream.finalMessage();
        if (msg.stop_reason === "refusal") failed = "refusal";
        else if (msg.stop_reason === "max_tokens") failed = "too long";
        if (failed && !answer) ctrl.enqueue(enc.encode("Sorry, I can't answer that one. Please ask the MD."));
        const u = msg.usage;
        if (row) await db.from("assistant_questions").update({
          answer, failed, model: msg.model,
          input_tokens: u.input_tokens, output_tokens: u.output_tokens,
          cache_read_tokens: u.cache_read_input_tokens ?? 0, cache_write_tokens: u.cache_creation_input_tokens ?? 0,
        }).eq("id", row.id);
      } catch (e) {
        failed = e instanceof Error ? e.message.slice(0, 300) : "error";
        console.error("mr-kivu:", failed);
        ctrl.enqueue(enc.encode(answer ? "\n\n(Sorry, I was cut off. Please ask again.)" : "Sorry, I couldn't answer just now. Please try again in a minute."));
        if (row) await db.from("assistant_questions").update({ answer: answer || null, failed }).eq("id", row.id);
      }
      ctrl.close();
    },
  });
  return new Response(out, { headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache", "X-Question-Id": row?.id ?? "" } });
});
