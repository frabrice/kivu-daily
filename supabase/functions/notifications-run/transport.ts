import { ALL_DAYS, esc, hm, longDay, plural, RuleDef } from "./core.ts";
import type { Built, Ctx } from "./core.ts";
import { shiftDay } from "../_shared/depositRules.ts";

// Internal transport (MD, 27 Dec 2026): danger, an agent who is not home, a
// shift nobody could reach, tomorrow's motos, and the month in numbers.

async function facts<T>(ctx: Ctx, what: string, id?: string): Promise<T> {
  const { data, error } = await ctx.db.rpc("transport_facts", { p_what: what, p_id: id ?? null });
  if (error) throw new Error(error.message);
  return data as T;
}
const money = (n: number) => `${Math.round(Number(n)).toLocaleString("en-US")} RWF`;
const phone = (p: string | null) => (p ?? "").replace(/^250(\d{3})(\d{3})(\d{3})$/, "0$1 $2 $3");
interface Ride { name: string; phone: string | null; point: string | null; slot: string; left: string; at: string; no_answer: boolean; rider: string | null; home: boolean }
interface Req { by: string; to: string; why: string }

export const transportRules: Record<string, RuleDef> = {
  ride_danger: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async () => null,
    build: async (p, ctx): Promise<Built | null> => {
      const q = await facts<Req | null>(ctx, "request", String(p.request_id));
      if (!q) return null;
      return {
        subject: `Danger: ${q.by} took the team car`, heading: `Danger: ${esc(q.by)} needs help`, intro: "They took the car at once, without waiting for a yes. Call them now.",
        table: { head: ["", ""], rows: [["What happened", esc(q.why)], ["Going to", esc(q.to)]] }, inApp: `Danger. ${q.by}: ${q.why}. Going to ${q.to}`, cta: { label: "Open transport", query: "page=transport" },
      };
    },
  },

  ride_not_home: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async () => null,
    build: async (p, ctx): Promise<Built | null> => {
      const r = await facts<Ride | null>(ctx, "ride", String(p.ride_id));
      if (!r || r.home) return null;
      return {
        subject: `${r.name} is not home yet`, heading: `${esc(r.name)} is not home yet`, intro: r.no_answer ? "The agent on shift called, and there was no answer." : "Nobody has confirmed it, and the agent on shift has not answered either.",
        table: { head: ["", ""], rows: [["Left the office", r.left], ["Phone", esc(phone(r.phone) || "Not written")], ["Goes to", esc(r.point ?? "Not written")], ["Taken by", esc(r.rider ?? "The team car")]] },
        inApp: `${r.name} left at ${r.left} and is not home yet. Phone ${phone(r.phone) || "not written"}`, cta: { label: "Open transport", query: "page=transport" },
      };
    },
  },

  ride_shift_missed: {
    kind: "event",
    // deno-lint-ignore require-await
    sample: async () => null,
    build: async (p, ctx): Promise<Built | null> => {
      const r = await facts<Ride | null>(ctx, "ride", String(p.ride_id));
      if (!r) return null;
      return {
        subject: `Nobody is on shift: no moto for ${r.name}`, heading: "Nobody is on shift", intro: `No moto came for ${esc(r.name)}, and 30 minutes after the start nobody has opened a shift.`,
        table: { head: ["", ""], rows: [["Shift started at", r.left], ["Moto expected at", r.at], ["Waits at", esc(r.point ?? "Not written")], ["Phone", esc(phone(r.phone) || "Not written")]] },
        inApp: `Nobody is on shift since ${r.left}. No moto came for ${r.name}`, cta: { label: "Open transport", query: "page=transport" },
      };
    },
  },

  ride_list_late: {
    kind: "scheduled", days: ALL_DAYS, at: hm(19),
    build: async (ctx) => {
      const l = await facts<{ rider: string; rides: number; why: string }[]>(ctx, "list_late");
      if (!l.length) return [];
      return [{
        subject: "Tomorrow's motos are not ready", heading: "Tomorrow's motos are not ready", intro: longDay(shiftDay(ctx.today, 1)),
        table: { head: ["Rider", "Rides", "What is missing"], rows: l.map((x) => [esc(x.rider), String(x.rides), esc(x.why)]) },
        inApp: `Tomorrow's motos: ${l.map((x) => `${x.rider}, ${x.why.toLowerCase()}`).join("; ")}`, cta: { label: "Open the lists", query: "page=transport&t=lists" },
      }];
    },
  },

  transport_month: {
    kind: "scheduled", days: ALL_DAYS, at: hm(8, 45), when: (today) => today.endsWith("-01"),
    build: async (ctx, force) => {
      const m = await facts<{ month: string; motos: number; car_cost: number; rides: number; results: { ok: number; of: number }; trips: number; km: number; who: { name: string; n: number; km: number }[] }>(ctx, "month");
      if (!force && !m.rides && !m.trips && !Number(m.motos)) return [];
      const name = new Date(`${m.month}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      return [{
        subject: `Transport in ${name}`, heading: `Transport in ${name}`, intro: `${plural(m.rides, "moto ride")}. ${m.results.ok} of ${m.results.of} times the person was at work on time.`,
        stats: [{ label: "Paid to moto riders", value: money(m.motos) }, { label: "Spent on the team car", value: money(m.car_cost) }, { label: "Kilometres of the team car", value: Number(m.km).toLocaleString("en-US") }],
        ...(m.who.length ? { table: { head: ["Who used the car", "Times", "Km"], rows: m.who.map((x) => [esc(x.name), String(x.n), Number(x.km).toLocaleString("en-US")]) } } : {}),
        inApp: `${name}: motos ${money(m.motos)}, team car ${money(m.car_cost)}, ${m.km} km`, cta: { label: "Open transport", query: "page=transport" },
      }];
    },
  },
};
