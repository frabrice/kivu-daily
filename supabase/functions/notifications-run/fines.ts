import { day, esc, personName, RuleDef, rows, rwf } from "./core.ts";
import type { Built, Ctx } from "./core.ts";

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

export const fineRules: Record<string, RuleDef> = {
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
