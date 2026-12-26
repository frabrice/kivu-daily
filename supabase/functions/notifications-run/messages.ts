import { ALL_DAYS, esc, hm, longDay, plural, RuleDef } from "./core.ts";
import type { Built, Ctx } from "./core.ts";
import { sendWithResend } from "../_shared/email.ts";
import { sendSms } from "../_shared/sms.ts";
import { shiftDay } from "../_shared/depositRules.ts";
import { letterHtml } from "./letter.ts";

// Messages to people outside: drivers by SMS, car owners and clients by email
// (MD, 26 Dec 2026). The database decides who, when and whether the limit
// allows it; this sends a few at a time and writes down what happened.

interface Person { id: string; channel: "sms" | "email"; address: string; name: string; title: string; body: string; lang: string; audience: string }
const FROM = () => Deno.env.get("MESSAGES_FROM_EMAIL") || "Kivu Ride <administration@kivuride.com>";

export async function sendMessages(ctx: Ctx): Promise<{ sent: number; failed: number; error?: string }> {
  const { data, error } = await ctx.db.rpc("claim_comm_people", { p_limit: 60 });
  if (error) return { sent: 0, failed: 0, error: error.message };
  const list = (data ?? []) as Person[], out = { sent: 0, failed: 0 } as { sent: number; failed: number; error?: string };
  for (let i = 0; i < list.length; i += 5) {
    const done = await Promise.all(list.slice(i, i + 5).map(async (p) => {
      try {
        if (p.channel === "sms") { const ok = await sendSms(p.address, p.body); return { id: p.id, ok, error: ok ? null : "InTouch did not take it" }; }
        const r = await sendWithResend(p.address, p.title, letterHtml(p.title, p.body), p.body, undefined, FROM());
        return { id: p.id, ok: r.success, error: r.success ? null : (r.error ?? "The email did not go").slice(0, 200) };
      } catch { return { id: p.id, ok: false, error: "Could not be sent" }; }
    }));
    // Written after every five, so a run that breaks off loses as little as possible.
    const { error: e } = await ctx.db.rpc("finish_comm_people", { p: done });
    if (e) return { ...out, error: e.message };
    out.sent += done.filter((x) => x.ok).length; out.failed += done.filter((x) => !x.ok).length;
  }
  return out;
}

async function facts<T>(ctx: Ctx, what: string, id?: string): Promise<T> {
  const { data, error } = await ctx.db.rpc("comm_facts", { p_what: what, p_id: id ?? null });
  if (error) throw new Error(error.message);
  return data as T;
}
export const TOPIC: Record<string, string> = { booking: "Booking a ride", fare: "Price of a ride", app: "The app does not work", lost: "Lost item", driver: "Complaint about a driver", car: "A car", money: "Money and payments", fine: "Fines", join: "Joining us as a driver", other: "Something else" };
const URGENT: Record<string, string> = { danger: "an accident or a danger", press: "the press", leaving: "a car owner who wants to leave" };
interface Ask { id: string; name: string | null; phone: string | null; email: string | null; question: string; urgent: string | null; by: string | null }

export const messageRules: Record<string, RuleDef> = {
  comm_urgent: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async () => null,
    build: async (p, ctx): Promise<Built | null> => {
      const a = await facts<Ask | null>(ctx, "ask", String(p.ask_id));
      if (!a?.urgent) return null;
      const what = URGENT[a.urgent] ?? "something urgent";
      return {
        subject: `Urgent: ${what}`, heading: `Urgent: ${what}`, intro: `${esc(a.by ?? "The Call Center")} passed this on.${a.urgent === "leaving" ? "" : " Only you or the head of the Call Center answers it."}`,
        table: { head: ["", ""], rows: [["Who", esc(a.name ?? "No name")], ["Phone", esc(a.phone ?? "—")], ["Email", esc(a.email ?? "—")], ["What they said", esc(a.question)]] },
        inApp: `Urgent, ${what}: ${a.name ?? "no name"}, ${a.phone ?? a.email ?? ""}`, cta: { label: "Open", query: "page=messages" },
      };
    },
  },

  comm_owner_late: {
    kind: "scheduled", days: ALL_DAYS, at: hm(9),
    build: async (ctx) => {
      const l = await facts<{ name: string; question: string; at: string; with: string | null }[]>(ctx, "owners_late");
      if (!l.length) return [];
      return [{
        subject: `${plural(l.length, "car owner")} waiting more than one day`, heading: "Car owners still without an answer", intro: "They wrote or called more than a day ago.",
        table: { head: ["Owner", "Asked", "Waiting for"], rows: l.map((x) => [esc(x.name), esc(x.question.slice(0, 160)), esc(x.with ?? "Our answer")]) },
        inApp: `${plural(l.length, "car owner")} waiting more than one day: ${l.map((x) => x.name).slice(0, 3).join(", ")}`, cta: { label: "Open messages", query: "page=messages" },
      }];
    },
  },

  comm_owner_news: {
    kind: "scheduled", days: [1], at: hm(17, 30),
    build: async (ctx) => {
      const l = await facts<{ name: string; why: string }[]>(ctx, "news_missing");
      if (!l.length) return [];
      return [{
        subject: `${plural(l.length, "car owner")} did not get the weekly news`, heading: "Car owners without their weekly news", intro: `News of the week that ended ${longDay(shiftDay(ctx.today, -2))}.`,
        table: { head: ["Owner", "Why"], rows: l.map((x) => [esc(x.name), esc(x.why)]) },
        inApp: `${plural(l.length, "car owner")} did not get the weekly news`, cta: { label: "Open the owners", query: "page=owner_news" },
      }];
    },
  },

  comm_month: {
    kind: "scheduled", days: ALL_DAYS, at: hm(8, 30), when: (today) => today.endsWith("-01"),
    build: async (ctx, force) => {
      const m = await facts<{ month: string; asks: number; in_time: number; at_once: number; change: string | null; topics: { topic: string; n: number }[] }>(ctx, "month");
      if (!force && !m.asks && !m.at_once) return [];
      const name = new Date(`${m.month}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      return [{
        subject: `What people asked us in ${name}`, heading: `What people asked us in ${name}`,
        intro: m.change ? `What we should change: “${esc(m.change)}”` : "Nobody wrote what we should change. Ask for it in the next meeting.",
        stats: [{ label: "Questions passed on", value: String(m.asks) }, { label: "Answered in time", value: String(m.in_time) }, { label: "Answered at once", value: String(m.at_once) }],
        ...(m.topics.length ? { table: { head: ["Asked most", "How many"], rows: m.topics.map((t) => [TOPIC[t.topic] ?? t.topic, String(t.n)]) } } : {}),
        inApp: `${name}: ${m.asks} questions passed on, ${m.in_time} answered in time`, cta: { label: "Open messages", query: "page=messages" },
      }];
    },
  },
};
