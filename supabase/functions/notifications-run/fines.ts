import { ALL_DAYS, day, esc, hm, longDay, personName, plural, RuleDef, rows, rwf } from "./core.ts";
import type { Block, Built, Ctx } from "./core.ts";
import { shiftDay } from "../_shared/depositRules.ts";

// Fines (MD, 24 Dec 2026): paid the day the driver gets it, one more day at
// most. After that Placide is alerted to take the car back. The database
// decides when (flag_unpaid_fines, alert_unpaid_fine); this says it.

interface AlertRow {
  id: string; source: string; note: string | null; created_by: string | null; outcome: string | null; outcome_note: string | null; closed_by: string | null;
  fine: {
    amount: number; fine_date: string; reason: string | null;
    driver: { full_name: string; phone: string | null } | null; vehicle: { plate_number: string } | null; payments: { amount: number }[];
  } | null;
}

async function load(ctx: Ctx, id: unknown): Promise<AlertRow | null> {
  const [a] = await rows<AlertRow>(ctx.db.from("fine_alerts").select(
    "id, source, note, created_by, outcome, outcome_note, closed_by, fine:driver_fines(amount, fine_date, reason, driver:drivers(full_name, phone), vehicle:vehicles(plate_number), payments:driver_fine_payments(amount))",
  ).eq("id", id as string));
  return a ?? null;
}
const sample = async (ctx: Ctx) => {
  const [a] = await rows<{ id: string }>(ctx.db.from("fine_alerts").select("id").order("created_at", { ascending: false }).limit(1));
  return a ? { alert_id: a.id } : null;
};
const cta = { label: "Open fines", query: "page=recovery_fines" };

// The daily check of every car, and the papers (MD, 26 Dec 2026).
interface DayFacts {
  cars: number; shift: boolean; started: boolean; busy: boolean; note: string | null; answered: number; cant: { plate: string; why: string }[];
  changed: { plate: string; amount: number; date: string; who: string; new: boolean }[]; open: number; open_total: number;
}
async function dayFacts(ctx: Ctx, d: string): Promise<DayFacts> {
  const { data, error } = await ctx.db.rpc("fine_day_facts", { p_day: d });
  if (error) throw new Error(error.message);
  return data as DayFacts;
}
const tracker = (ctx: Ctx) => { const id = ctx.responsibilities["fines_tracker"]; return id ? personName(ctx, id) : "The person who follows the fines"; };

export const fineRules: Record<string, RuleDef> = {
  // One message a day, when every car has its answer.
  fine_report: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async (ctx) => ({ day: ctx.today }),
    build: async (p, ctx): Promise<Built | null> => {
      const d = String(p.day ?? ctx.today), f = await dayFacts(ctx, d);
      const news = f.changed.filter((x) => x.new), gone = f.changed.filter((x) => !x.new);
      const blocks: Block[] = [];
      const table = (l: typeof news) => ({ head: ["Car", "Who", "Date", "Amount"], align: ["left", "left", "left", "right"] as ("left" | "right")[], rows: l.map((x) => [esc(x.plate), esc(x.who), day(x.date), rwf(Number(x.amount))]) });
      if (news.length) blocks.push({ heading: "New fines", table: table(news) });
      if (gone.length) blocks.push({ heading: "Cleared, gone from the website", table: table(gone) });
      if (f.cant.length) blocks.push({ heading: "Could not be checked", table: { head: ["Car", "Why"], rows: f.cant.map((x) => [esc(x.plate), esc(x.why)]) } });
      const text = `${news.length ? `${plural(news.length, "new fine")}, ${rwf(news.reduce((s, x) => s + Number(x.amount), 0))}` : "no new fine"}${gone.length ? `, ${gone.length} cleared` : ""}`;
      return {
        subject: `Fines, ${longDay(d)}: ${text}`, heading: "Every car was checked for fines", intro: f.note ? `They wrote: “${esc(f.note)}”` : longDay(d),
        stats: [{ label: "Cars checked", value: `${f.answered - f.cant.length} of ${f.cars}` }, { label: "New", value: String(news.length) }, { label: "Cleared", value: String(gone.length) }, { label: "Still to pay", value: rwf(Number(f.open_total)), sub: plural(f.open, "fine") }],
        blocks, inApp: `Fines checked on ${f.answered - f.cant.length} of ${f.cars} cars: ${text}. ${rwf(Number(f.open_total))} still to pay`, cta: { label: "Open the fines", query: "page=fines_today" },
      };
    },
  },

  fine_check_missed: {
    kind: "scheduled", days: ALL_DAYS, at: hm(8),
    build: async (ctx, force) => {
      const d = shiftDay(ctx.today, -1), f = await dayFacts(ctx, d);
      if (!force && (!f.started || !f.shift || f.busy || f.answered > 0)) return [];
      return [{
        subject: `Fines: no car was checked on ${longDay(d)}`, heading: "No car was checked for fines", intro: `${esc(tracker(ctx))} had a shift on ${longDay(d)}, and no car has an answer. Ask what happened. If the shift was too busy, mark it, so it does not count.`,
        inApp: `No car was checked for fines on ${longDay(d)}`, cta: { label: "Open the fines", query: "page=fines_today" },
      }];
    },
  },

  papers_week: {
    kind: "scheduled", days: [1], at: hm(8, 30),
    build: async (ctx, force) => {
      const { data, error } = await ctx.db.rpc("fines_papers_line");
      if (error) throw new Error(error.message);
      const l = data as { on_file: number; needed: number; ending: number; to_confirm: number };
      const gap = l.needed - l.on_file;
      if (!force && !gap && !l.ending) return [];
      return [{
        subject: `Papers: ${gap} missing, ${l.ending} ending in 30 days or ended`, heading: "The papers of cars and drivers", intro: `${l.on_file} of ${l.needed} papers are in Kivu Daily.`,
        stats: [{ label: "Missing", value: String(gap) }, { label: "Ending in 30 days, or ended", value: String(l.ending) }, { label: "Driver papers to confirm", value: String(l.to_confirm) }],
        inApp: `Papers: ${gap} missing, ${l.ending} ending in 30 days or ended`, cta: { label: "Open the papers", query: "page=car_papers" },
      }];
    },
  },

  fine_unpaid_alert: {
    kind: "event",
    sample,
    build: async (p, ctx): Promise<Built | null> => {
      const a = await load(ctx, p.alert_id);
      const f = a?.fine;
      if (!a || !f) return null;
      const left = Number(f.amount) - f.payments.reduce((s, x) => s + Number(x.amount), 0);
      if (left <= 0) return null; // paid in the meantime
      const who = f.driver?.full_name.trim() ?? "The driver";
      const plate = f.vehicle?.plate_number ?? "no car recorded";
      return {
        subject: `Fine not paid: ${who} (${plate}), ${rwf(left)}. Take the car back`,
        heading: "Take the car back until this fine is paid",
        intro: a.source === "system"
          ? `${esc(who)} got a fine and has not paid it. The rule is to pay the same day, with one more day at most, and that time has passed.`
          : `${esc(personName(ctx, a.created_by))} asks you to act on this unpaid fine.${a.note ? ` They wrote: “${esc(a.note)}”` : ""}`,
        table: {
          head: ["", ""],
          rows: [["Driver", esc(who)], ["Phone", esc(f.driver?.phone ?? "—")], ["Car", esc(plate)], ["Fine date", day(f.fine_date)], ["Still to pay", rwf(left)], ["Reason", esc(f.reason ?? "—")]],
        },
        footnote: "When you have acted, open Fines and record what happened.",
        inApp: `Take the car back: ${who} (${plate}) has not paid a fine of ${rwf(left)}`,
        cta,
      };
    },
  },

  fine_alert_answered: {
    kind: "event",
    sample,
    build: async (p, ctx): Promise<Built | null> => {
      const a = await load(ctx, p.alert_id);
      if (!a?.fine || !a.outcome) return null;
      const who = a.fine.driver?.full_name.trim() ?? "The driver";
      const what = a.outcome === "car_taken" ? "the car was taken back" : a.outcome === "agreed" ? "an agreement was made" : "the fine was paid";
      return {
        subject: `Fine of ${who}: ${what}`,
        heading: `Fine of ${esc(who)}: ${what}`,
        intro: `${esc(personName(ctx, a.closed_by))} answered the alert.${a.outcome_note ? ` “${esc(a.outcome_note)}”` : ""} Keep following the fine until it is paid.`,
        inApp: `Fine of ${who}: ${what}`,
        cta,
      };
    },
  },
};
