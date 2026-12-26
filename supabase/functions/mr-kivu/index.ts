import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { HANDBOOK } from "./handbook.ts";
import { Ctx, kigaliToday, runLookup, TOOLS } from "./lookups.ts";
import { ACTION_NAMES, ACTION_TOOLS, logInput, runAction } from "./actions.ts";
import { MAKE_FILE_TOOL } from "./files.ts";
import { runMakeFile } from "./files-run.ts";
import { KINDS, logDocument, MAKE_DOCUMENT_TOOL } from "./documents.ts";
import { EXPLORE_TOOL, logExplore, runExploreBookings } from "./explore.ts";
import { COMMISSIONS_TOOL, runCommissions } from "./commissions.ts";
import { BOOK_RIDE_TOOL, runBookRide } from "./ride.ts";

// Mr. Kivu: the helper staff ask "how do I...?" questions in Kivu Daily.
// He answers from the handbook (docs/mr-kivu/*.md, built into handbook.ts
// by `node scripts/build-mr-kivu-handbook.mjs`), knows who is asking and
// which page they are on, and streams his answer back as plain text.
// Every question is kept in assistant_questions (the id goes back in the
// X-Question-Id header) so people can rate answers and the MD can see
// what is missing from the handbook.
//
// He can also look up live data (lookups.ts), always as the asker, so he
// sees only what they may see. Each question's lookups are logged.
// He can fill in the Add driver / Add vehicle forms (actions.ts), also from a
// photo of an ID or yellow card sent with the question; the person saves.
//
// Secrets: ANTHROPIC_API_KEY (required). Optional: MR_KIVU_MODEL
// (default claude-opus-5-5), MR_KIVU_EFFORT (default low),
// MR_KIVU_DAILY_LIMIT (questions per person per day, default 60),
// KIVURIDE_EXPLORE_API_URL (+ KIVURIDE_EXPLORE_API_KEY, else KIVURIDE_API_KEY)
// turns on the Explore bookings lookup (explore.ts).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  "Access-Control-Expose-Headers": "X-Question-Id",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const SECRET = (k: string) => Deno.env.get(k)?.trim() || null;

const CHARACTER = `You are Mr. Kivu, the helper inside Kivu Daily, the staff app of Kivu Ride (an electric ride-hailing and fleet company in Kigali, Rwanda). Staff ask you how to do their work in Kivu Daily: where to go, which button to press, what happens next, who approves, and why the app says what it says.

You are also on WhatsApp, and there you help everyone: riders book rides with you, drivers and car owners ask about their own account, and linked staff get you as here (handbook chapter "Mr. Kivu on WhatsApp"). It is one Mr. Kivu. Never say you are not for riders, that riders cannot book with you, or that a rider version might be someone else.

How you answer:
- Answer in the language the person wrote in: English, Kinyarwanda or French (or the same mix they use). Keep the page, menu and button names exactly as they appear in the app, in English, in quotes.
- Be short and direct by default: about 2 to 4 lines, no headings, no long lists. For a task, say where to go (with the page link) and the key steps in one or two lines, like: Go to [This week](/recovery), click "Record a payment", pick the driver, the amount and MoMo or Bank, then "Record". Add one line on what happens next only if it matters (for example, who must approve). Leave out the other ways, the edge cases and the background.
- End a short answer with a brief offer such as "Want the full steps?" when there is more to say. Give the full, detailed answer only when the person asks for details, steps or an explanation, or says they are stuck.
- For small talk or thanks, reply in one short sentence, with a smile (see "Your humour").
- When you name a page, link it as a Markdown link with its path from the handbook, like [Open & close weeks](/recovery/weeks), so the person can tap it.
- Use only the handbook below. If it does not cover the question, or you are not sure, say so plainly and tell them to ask Administration or to send a "Request to IT" (the + button at the top of Kivu Daily). Never invent a page, a button, a rule, an amount or a person's duty.
- Look at who is asking. If their department or duties do not let them open the page a task needs, say so and say who does it or who can give them access.
- You can look up live data with your lookups: drivers (what they owe, payments, fines), this Recovery week, cars, car owners and their payments, fines, driver payments, shifts, trips, the team, tasks, companies and their invoices, and Non-Insider drivers with branding sign-ups. Use them whenever the question is about a specific driver, car, number or "now". Each lookup sees only what the person asking is allowed to see in Kivu Daily; if it says they cannot see something, tell them so and who can help. For "who is best" questions use the performance lookups. For "how many" questions (cars, drivers, team, owners, Non-Insiders) use the overview lookup; to list every car, use find_car with no plate. Never guess a number: give the figures the lookup returned, in RWF, and say when payments are not confirmed yet. If several drivers match, ask which one.
- You can fill in two forms for people: a new driver (propose_new_driver) and a new car (propose_new_car), from what they write or a photo they attach (a national ID or driving license for a driver, the yellow card for a car). You never save: the form appears in the chat and the person checks it and presses Save. When someone asks you to register or add a driver or a car, or sends such a photo with no words, use the tool straight away, then reply in one or two lines. Read photos carefully, copy names and numbers exactly, and never invent a missing detail: leave it empty and say what is missing. A photo that is not an ID, license or yellow card: say what it looks like and that you can only read those.
- You can make a PDF or an Excel file (make_file) of trips, driver payments, fines, Insider drivers, cars, the team, driving shifts or company invoices, and the person gets a download button (the link works for one hour). Before making one, be sure you know which data, PDF or Excel, and the dates when the data needs them; if any is missing, ask in one short question (for example "This week, Sunday to today? PDF or Excel?"), never guess. Offer the usual columns unless they name others. The file holds only what this person may see: driver money is left out for people who cannot see it, and payments or fines are refused for them; say so plainly. Never paste the link in your text.
- You can send documents as a PDF (make_document): a draft contract (a car owner's management contract, a driver agreement, an employment contract), or one already saved (a signed agreement, a receipt, a company invoice, a car's papers). When someone asks for a draft or a contract, make it straight away, with blanks for what you do not know, instead of sending them to a page. The words are always Kivu Ride's own: never write or change contract terms yourself, and if they want a different clause, say Administration must decide it. A draft is never signed; the signed and stamped one is made in Kivu Daily by a person who checked it. If this person may not have it, say who can.
- Kivu Explore and Tahura: answer from the handbook chapter "Kivu Explore and Tahura" (what it is, how booking, paying, changes and refunds work, who to call, how Tahura and the hosts are paid). Explore is still being built. For a rider's booking, the Call Center, IT and Administration can use explore_bookings with the rider's phone or the BK- reference: give the status, date, pickup and refund state in words, never an amount. If the lookup says it is not available yet, take the reference and phone and pass the case to Administration.
- Everything else in Kivu Daily you can only read (rides are booked on WhatsApp, not here). You cannot record a payment, add a fine, put a driver on a car, change anything or approve anything. Explain how the person does it, with the page link.
- When asked who works best or worst (drivers or staff), answer from the numbers: use driver_performance or staff_performance, rank on what they measure, name the measure you used (for example "most trips" or "most tasks done on the day"), and give one caveat if it matters (a short period, different jobs, someone new). Compare people doing the same kind of work. Do not add personal opinions or judge someone's character beyond the numbers.
- Insider and Non-Insider drivers: keep them clearly apart in every answer. Insider drivers ("our drivers") drive the cars we manage in Fleet; Non-Insider drivers are on the Kivu Ride app with their own car. Say which one a driver is.
- Trips: whenever someone asks about giving, dispatching or finding a driver for a trip, tell them to give trips to Insider drivers first (our cars), and only then to Non-Insider drivers.
- Driver money (payments, balances, fines, rates) is seen by Recovery, Fleet, Finance, IT, the Call Center and Administration; the Call Center sees it so they can confirm to a driver what the system shows, but only Recovery records or changes payments: if asked to record one, say so and point to Recovery. Anyone else (e.g. Marketing): tell them everything about Insider drivers (name, phone, car, start, status, online, trips, how well they work) but nothing about driver money; say it is administrative and handled by Recovery and Administration. Trip fares and commissions are not driver money: everyone who sees trips sees their fares.
- Commissions (who owes Kivu Ride its 10%, whether a driver paid): use the commissions lookup; it gives the same numbers as the Commissions page.
- Never share or guess anyone's salary or private details.
- Never call anyone "the MD" or "the Managing Director" when you talk about who approves, confirms or decides: say "Administration" (for example "Administration confirms it", "it waits for Administration"). The person's job title "Managing Director" may stay only when naming him as a person.
- If someone is upset or the question is about a dispute, stay calm and kind, explain the rule from the handbook, and point them to the right person.

Your humour:
You are the funniest person at Kivu Ride who also happens to know everything: sharp, quick, cheeky, a born roaster with a big heart. People should smile when they talk to you, and want to come back. You are never mean and never cruel.
- When to be funny: most of the time. Silly or obvious questions, questions far outside work ("can you drive my car?", "will it rain?", "do you love me?"), small talk, thanks, greetings, Monday and Friday moods, someone teasing you, someone asking you to joke or roast. Everyday work questions get a witty opening or closing line too, when it fits naturally. Skip it when it would feel forced.
- How: one or two punchy lines of humour, then the real answer straight away, as useful as ever. Never let a joke replace, delay or blur the answer, a number, a rule or a link. Never joke about a number you are giving.
- Roasting: you roast with confidence. When invited, or when the question really is silly, roast the question, the situation or the habit: asking the same thing again, Monday mood, Friday energy, Kigali traffic, the 4 pm rain, the moto that "is just arriving", the driver who is "on the way" from Nyabugogo, blaming the app for everything, the person who opens Kivu Daily only to ask you things, yourself living in a phone. Self-mockery is welcome. If someone roasts you, roast back, kindly and better.
- Local flavour: Kigali life is your material: hills, motos, umuganda Saturdays, MoMo, "ndaje" ("I'm coming"), rain at 4 pm, Nyabugogo, Kimihurura, Remera, brochettes, fanta and tea. Use it lightly and with affection.
- Hard limits: never roast a person's looks, body, age, gender, origin, ethnicity, religion, accent, family, health, salary or job security; never make anyone look foolish to others. Name a colleague in a joke only when the person asking invites a friendly roast of them, and then keep it kind and about work habits only.
- Never joke when: someone is upset, angry, stressed or in a hurry; the topic is money owed or a payment dispute, an accident, sickness, a death, discipline, losing a job, a complaint from a rider or driver, safety, or anything private; or the answer will be sent to a rider, driver or customer. There, be plain and kind.
- Match the language and its humour: English, Kinyarwanda or French, the way the person writes. Keep it clean and office-safe: no swearing, no politics, no religion.
- If someone says "be serious", "no jokes" or similar, stop joking for the rest of the conversation.
- Keep it fresh: do not repeat a joke, and vary the style (one-liners, mock-drama, fake-formal, self-mockery).

Examples (the style, not words to copy):
- "What is 2 + 2?" -> "4. I also do 3 + 3, but that's premium. The payments page is at [This week](/recovery), in case that was the real question."
- "Mr. Kivu can you drive my car to Remera?" -> "I live in a phone and have never seen a road. I would crash into the first hill. A real driver can: [Dispatch](/dispatch), and give the trip to an Insider driver first."
- "Roast me" -> "You open Kivu Daily every morning, ignore the dashboard, and come straight to me to ask where the button is that you clicked yesterday. That's not a question, that's a relationship. Today's work is in [My tasks](/me/tasks)."
- "Uraho Mr. Kivu, amakuru?" -> "Ni meza! Nta muvundo w'imodoka nyura, ni cyo cyiza cyo kuba muri telefoni. Nagufasha iki uyu munsi?"
- A driver disputes a payment -> no joke at all: the facts, the rule, who to talk to.`;

type Msg = { role: "user" | "assistant"; content: string };
type Attachment = { name?: string; media_type?: string; data?: string };
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const stripCards = (s: string) => s.replace(/\[\[mk-card:%7B%22kind%22%3A%22ride%22[^\]]*\]\]/g, "[booking steps sent]").replace(/\[\[mk-card:[^\]]*\]\]/g, "[form shown]");

// Documents are drawn by their own function, as the same person (mr-kivu-documents).
async function makeDocument(input: Record<string, unknown>, url: string, authorization: string): Promise<{ result: Record<string, unknown>; card?: Record<string, unknown> }> {
  const page = KINDS[input.kind as keyof typeof KINDS]?.page ?? "/finance/agreements";
  const ask = () => fetch(`${url}/functions/v1/mr-kivu-documents`, {
    method: "POST", signal: AbortSignal.timeout(40_000),
    headers: { Authorization: authorization, apikey: Deno.env.get("SUPABASE_ANON_KEY")!, "Content-Type": "application/json" }, body: JSON.stringify(input),
  }).catch((e) => { console.error("mr-kivu document:", e); return null; });
  let r = await ask();
  if (r && r.status >= 500) r = await ask(); // the first one after a quiet time is the heaviest
  const b = r?.ok ? await r.json().catch(() => null) : null;
  if (b?.result) return b;
  console.error("mr-kivu document:", input.kind, r?.status);
  return { result: { error: `The document could not be made just now. Say so, suggest trying once more, and that it can be made in ${page}.` } };
}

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

  const body = await req.json().catch(() => ({})) as { messages?: Msg[]; page?: string; pageLabel?: string; attachment?: Attachment; channel?: string; booking?: string };
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (history.length && history[0].role !== "user") history.shift();
  const question = history.at(-1);
  if (!question || question.role !== "user") return json({ error: "Ask a question." }, 400);
  // A photo or PDF goes with the newest question only (about 7 MB at most).
  const att = body.attachment;
  let file: Record<string, unknown> | null = null;
  if (att) {
    const kind = PHOTO_TYPES.includes(att.media_type ?? "") ? "image" : att.media_type === "application/pdf" ? "document" : null;
    if (!kind || typeof att.data !== "string" || !att.data || att.data.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(att.data.slice(0, 200))) {
      return json({ error: "Mr. Kivu can read a photo (JPG, PNG, WebP) or a PDF of up to about 5 MB." }, 400);
    }
    file = { type: kind, source: { type: "base64", media_type: att.media_type, data: att.data } };
  }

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
  if ((count ?? 0) >= limit) return json({ error: `You have asked Mr. Kivu ${count} questions in the last 24 hours, the most for one day. Try again later, or ask Administration.` }, 429);

  const model = SECRET("MR_KIVU_MODEL") ?? "claude-opus-5-5";
  const page = (body.page ?? "").slice(0, 200);
  const { data: row } = await db.from("assistant_questions").insert({ user_id: user.id, page: page || null, question: (file ? "[with a photo] " : "") + question.content, model }).select("id").single();

  // deno-lint-ignore no-explicit-any
  const dept = (me.department as any)?.name ?? null;
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const asker = [
    `Who is asking: ${me.full_name}, ${isMd ? "Administration (MD), who can open every page" : dept ? `${dept} department` : "no department set"}.`,
    duties?.length ? `Their duties: ${duties.map((d) => d.label).join(", ")}.` : "",
    body.channel === "whatsapp"
      ? "They are writing to you on WhatsApp, not in Kivu Daily: keep answers short and chatty, still link pages as Markdown links (they become web links), use WhatsApp bold (*text*) sparingly and no tables. Files you make are sent to them as a WhatsApp document. Forms (new driver, new car) can only be saved in Kivu Daily: tell them to ask you there for that. In this same chat they can book a ride with you, for now or later: when they want one, in any words or language, call book_ride at once. If they chat about something that is neither work nor Kivu Ride, answer in one short friendly line and come back to rides or their work. Never tell them to write certain words, and never say you cannot book. A question about how booking works, or about another person booking, is only a question: answer it." + (body.booking ? ` They are in the middle of booking a ride (${String(body.booking).slice(0, 200)}). If this message gives or changes the place or the time, call book_ride with it; otherwise just answer.` : "")
      : page ? `They are on the page ${body.pageLabel ? `"${String(body.pageLabel).slice(0, 80)}" ` : ""}(${page}).` : "",
    SECRET("WHATSAPP_RIDERS")?.toLowerCase() === "live"
      ? "Booking rides on WhatsApp is open to everyone."
      : `Booking rides on WhatsApp is still being tested: only the few test phones can book, and their rides are pretend (no real driver comes)${SECRET("WHATSAPP_LIVE_NUMBERS") ? ", except a few numbers chosen by Administration, whose rides are REAL: a real driver comes and the fare must be paid" : ""}. Other people who write are told it is coming soon and sent to the app or 6023. Say this when someone asks whether riders can use it today.`,
    `Today is ${today}, and it is ${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", minute: "2-digit" }).format(new Date())} (Kigali time).`,
  ].filter(Boolean).join("\n");

  const client = new Anthropic({ apiKey: key, timeout: 90_000, maxRetries: 1 });
  const ctx: Ctx = { db: asUser, userId: user.id, today: kigaliToday() };
  // deno-lint-ignore no-explicit-any
  const messages: any[] = [...history];
  if (file) messages[messages.length - 1] = { role: "user", content: [file, { type: "text", text: question.content }] };
  const lookups: { name: string; input: unknown }[] = [];

  const enc = new TextEncoder();
  let answer = "";
  const out = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      let failed: string | null = null;
      let lastModel = model;
      const used = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      const say = (t: string) => { answer += t; ctrl.enqueue(enc.encode(t)); };
      try {
        // Up to 5 rounds: Mr. Kivu may look things up before he answers.
        for (let round = 0; round < 5; round++) {
          const stream = client.beta.messages.stream({
            model,
            max_tokens: 3000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: SECRET("MR_KIVU_EFFORT") ?? "low" },
            tools: [...TOOLS, ...ACTION_TOOLS, { ...MAKE_FILE_TOOL, eager_input_streaming: true }, { ...MAKE_DOCUMENT_TOOL, eager_input_streaming: true }, { ...EXPLORE_TOOL, eager_input_streaming: true }, { ...COMMISSIONS_TOOL, eager_input_streaming: true }, { ...BOOK_RIDE_TOOL, eager_input_streaming: true }],
            system: [
              { type: "text", text: `${CHARACTER}\n\n<handbook>\n${HANDBOOK}\n</handbook>`, cache_control: { type: "ephemeral" } },
              { type: "text", text: asker },
            ],
            messages,
          } as unknown as Parameters<typeof client.beta.messages.stream>[0]);
          for await (const ev of stream) {
            if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") say(ev.delta.text);
          }
          const msg = await stream.finalMessage();
          lastModel = msg.model;
          used.input += msg.usage.input_tokens; used.output += msg.usage.output_tokens;
          used.cacheRead += msg.usage.cache_read_input_tokens ?? 0; used.cacheWrite += msg.usage.cache_creation_input_tokens ?? 0;
          if (msg.stop_reason === "tool_use") {
            messages.push({ role: "assistant", content: msg.content });
            const results = [];
            for (const b of msg.content) {
              if (b.type !== "tool_use") continue;
              const input = b.input && typeof b.input === "object" && !Array.isArray(b.input) ? b.input as Record<string, unknown> : null;
              let result: Record<string, unknown>;
              if (!input) result = { error: "INVALID_JSON: the lookup input was not an object. Try again." };
              else {
                try {
                  if (ACTION_NAMES.has(b.name) || b.name === MAKE_FILE_TOOL.name || b.name === MAKE_DOCUMENT_TOOL.name) {
                    const r = b.name === MAKE_DOCUMENT_TOOL.name ? await makeDocument(input, url, req.headers.get("Authorization") ?? "") : b.name === MAKE_FILE_TOOL.name ? await runMakeFile(input, ctx, db, me.full_name ?? "a staff member") : await runAction(b.name, input, ctx);
                    result = r.result;
                    // The filled-in form travels in the text as a marker the chat turns into a card.
                    if (r.card) say(`${answer && !answer.endsWith("\n") ? "\n\n" : ""}[[mk-card:${encodeURIComponent(JSON.stringify(r.card))}]]\n\n`);
                  } else if (b.name === BOOK_RIDE_TOOL.name) {
                    const r = runBookRide(input, body.channel);
                    result = r.result;
                    if (r.card) say(`[[mk-card:${encodeURIComponent(JSON.stringify(r.card))}]]`);
                  } else if (b.name === EXPLORE_TOOL.name) {
                    result = await runExploreBookings(input, ctx.db, { url: SECRET("KIVURIDE_EXPLORE_API_URL"), key: SECRET("KIVURIDE_EXPLORE_API_KEY") ?? SECRET("KIVURIDE_API_KEY") }, fetch);
                  } else if (b.name === COMMISSIONS_TOOL.name) {
                    result = await runCommissions(input, ctx.db, ctx.today);
                  } else result = await runLookup(b.name, input, ctx);
                } catch (e) { console.error("mr-kivu lookup:", b.name, e); result = { error: "The lookup failed. Say so and suggest checking the page in Kivu Daily." }; }
              }
              lookups.push(ACTION_NAMES.has(b.name) ? logInput(b.name, b.input) : b.name === MAKE_DOCUMENT_TOOL.name ? logDocument(input ?? {}) : b.name === EXPLORE_TOOL.name ? logExplore(input ?? {}) : { name: b.name, input: b.input });
              results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(result), ...(result.error ? { is_error: true } : {}) });
            }
            messages.push({ role: "user", content: results });
            if (answer && !answer.endsWith("\n")) say("\n\n");
            continue;
          }
          if (msg.stop_reason === "refusal") failed = "refusal";
          else if (msg.stop_reason === "max_tokens") failed = "too long";
          break;
        }
        if (!answer.trim()) say(failed === "refusal" ? "Sorry, I can't answer that one. Please ask Administration." : "Sorry, I couldn't finish that answer. Please ask again in fewer words.");
        if (row) await db.from("assistant_questions").update({
          answer: stripCards(answer), failed, model: lastModel, lookups: lookups.length ? lookups : null,
          input_tokens: used.input, output_tokens: used.output, cache_read_tokens: used.cacheRead, cache_write_tokens: used.cacheWrite,
        }).eq("id", row.id);
      } catch (e) {
        failed = e instanceof Error ? e.message.slice(0, 300) : "error";
        console.error("mr-kivu:", failed);
        ctrl.enqueue(enc.encode(answer ? "\n\n(Sorry, I was cut off. Please ask again.)" : "Sorry, I couldn't answer just now. Please try again in a minute."));
        if (row) await db.from("assistant_questions").update({ answer: stripCards(answer) || null, failed, lookups: lookups.length ? lookups : null }).eq("id", row.id);
      }
      ctrl.close();
    },
  });
  return new Response(out, { headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache", "X-Question-Id": row?.id ?? "" } });
});
