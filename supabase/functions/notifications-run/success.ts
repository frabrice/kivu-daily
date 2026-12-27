import { ALL_DAYS, esc, hm, plural, RuleDef } from "./core.ts";
import type { Built, Ctx } from "./core.ts";

// Driver success (MD, 27 Dec 2026): an accident, a problem nobody answered,
// fewer than half of the drivers online at 17:00, the week and the month.

async function facts<T>(ctx: Ctx, what: string, id?: string): Promise<T> {
  const { data, error } = await ctx.db.rpc("success_facts", { p_what: what, p_id: id ?? null });
  if (error) throw new Error(error.message);
  return data as T;
}
const money = (n: number) => `${Math.round(Number(n)).toLocaleString("en-US")} RWF`;
const phone = (p: string | null) => (p ?? "").replace(/\D/g, "").replace(/^250/, "0").replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3") || "Not written";
const REASON: Record<string, string> = { phone: "Phone or app problem", payment: "Payment", garage: "Car in the garage", sick: "Sick", day_off: "Day off", accident: "Accident", left: "Not our driver any more" };
const LOSS: Record<string, string> = { too_far: "the driver was too far", more_money: "the driver asked for more money", client_changed: "the client changed their mind", client_absent: "the client did not come", car_problem: "problem with the car", no_answer: "nobody answers", other: "another reason" };
interface Problem { driver: string; phone: string | null; plate: string | null; reason: string; note: string | null; state: string; who: string | null }
const OPEN = { label: "Open driver success", query: "page=driver_success" };

export const successRules: Record<string, RuleDef> = {
  success_accident: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async () => null,
    build: async (p, ctx): Promise<Built | null> => {
      const x = await facts<Problem | null>(ctx, "problem", String(p.problem_id));
      if (!x) return null;
      return {
        subject: `Accident: ${x.driver}`, heading: `Accident: ${esc(x.driver)}`, intro: "Written by the Call Center after a call. Call the driver now.",
        table: { head: ["", ""], rows: [["Car", esc(x.plate ?? "Not written")], ["Phone", esc(phone(x.phone))], ["What we know", esc(x.note ?? "Nothing more yet")]] },
        inApp: `Accident. ${x.driver}, ${x.plate ?? "no car written"}: ${x.note ?? "call the driver"}`, cta: { label: "Open the problems", query: "page=driver_success&t=problems" },
      };
    },
  },

  success_problem_late: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async () => null,
    build: async (p, ctx): Promise<Built | null> => {
      const x = await facts<Problem | null>(ctx, "problem", String(p.problem_id));
      if (!x || !["open", "date"].includes(x.state)) return null;
      return {
        subject: `No answer yet: ${x.driver}`, heading: `${esc(x.driver)} still waits`, intro: `${esc(x.who ?? "Nobody")} had to answer, and the time is over. Ask what is missing.`,
        table: { head: ["", ""], rows: [["Problem", REASON[x.reason] ?? esc(x.reason)], ["Note", esc(x.note ?? "")], ["Car", esc(x.plate ?? "Not written")]] },
        inApp: `${x.driver}: ${(REASON[x.reason] ?? x.reason).toLowerCase()}. ${x.who ?? "Nobody"} has not answered in time`, cta: { label: "Open the problems", query: "page=driver_success&t=problems" },
      };
    },
  },

  success_few_online: {
    kind: "scheduled", days: ALL_DAYS, at: hm(17),
    build: async (ctx, force) => {
      const f = await facts<{ may: number; on: number; off: { name: string; phone: string | null; plate: string }[] }>(ctx, "online");
      if (!f.may || (!force && f.on * 2 >= f.may)) return [];
      return [{
        subject: `Only ${f.on} of ${plural(f.may, "driver")} online`, heading: `${f.on} of ${plural(f.may, "driver")} online now`, intro: "These drivers are on shift, may drive, and are not online in the app.",
        table: { head: ["Driver", "Phone", "Car"], rows: f.off.map((x) => [esc(x.name), esc(phone(x.phone)), esc(x.plate)]) },
        inApp: `${f.on} of ${f.may} drivers on shift are online. Offline: ${f.off.map((x) => x.name).join(", ")}`, cta: OPEN,
      }];
    },
  },

  success_week: {
    kind: "scheduled", days: [1], at: hm(8, 15),
    build: async (ctx, force) => {
      const w = await facts<{ drivers: number; half: number; fares: number; days: number; online8: number; lost: number; why: Record<string, number>; rows: { name: string; hours: number; trips: number; fares: number }[] }>(ctx, "week");
      if (!force && !w.drivers) return [];
      const why = Object.entries(w.why).sort((a, b) => b[1] - a[1])[0];
      return [{
        subject: `Our drivers last week: ${money(w.fares)} from the app`, heading: "Our drivers last week",
        intro: `${plural(w.lost, "trip")} cancelled after a driver said yes${why ? `. Most often: ${LOSS[why[0]] ?? why[0]}` : ""}.`,
        stats: [{ label: "Earned half of the deposit in the app", value: `${w.half} of ${w.drivers}` }, { label: "Days online 8 hours or more", value: `${w.online8} of ${w.days}` }, { label: "Money from the app", value: money(w.fares) }],
        table: { head: ["Driver", "Hours online", "Trips", "From the app"], rows: w.rows.map((r) => [esc(r.name), String(r.hours), String(r.trips), money(r.fares)]) },
        inApp: `${w.half} of ${w.drivers} drivers earned half of the deposit in the app. ${w.lost} trips lost after a yes`, cta: OPEN,
      }];
    },
  },

  success_month: {
    kind: "scheduled", days: ALL_DAYS, at: hm(8, 50), when: (today) => today.endsWith("-01"),
    build: async (ctx) => {
      const m = await facts<{ month: string; started: string[]; ended: { name: string; why: string }[]; applied: number; calls: number; kept: { ok: number; of: number }; idle: string[] }>(ctx, "month");
      const name = new Date(`${m.month}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      return [{
        subject: `Our drivers in ${name}`, heading: `Our drivers in ${name}`,
        intro: `${plural(m.applied, "person", "people")} applied. ${plural(m.calls, "call")} with drivers saved${m.kept.of ? `, and ${m.kept.ok} of ${m.kept.of} agreements kept` : ""}.`,
        table: { head: ["", ""], rows: [["New drivers", esc(m.started.join(", ") || "Nobody")], ["Drivers who left", m.ended.map((x) => `${esc(x.name)} (${esc(x.why)})`).join(", ") || "Nobody"], ["Cars without a driver now", esc(m.idle.join(", ") || "None")]] },
        inApp: `${name}: ${m.started.length} new, ${m.ended.length} left, ${plural(m.idle.length, "car")} without a driver`, cta: OPEN,
      }];
    },
  },
};
