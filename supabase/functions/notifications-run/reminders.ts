import { esc, personName, RuleDef, rows } from "./core.ts";
import type { Built } from "./core.ts";

// A reminder the Call Center head sent by hand (MD, 24 Dec 2026): the work
// still open today, or a shift not started. remind_colleagues() decides who.
const kigaliDay = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);

export const reminderRules: Record<string, RuleDef> = {
  work_reminder: {
    kind: "event",
    sample: async (ctx) => {
      const [r] = await rows<{ to_id: string; from_id: string | null; kind: string }>(ctx.db.from("work_reminders").select("to_id, from_id, kind").order("created_at", { ascending: false }).limit(1));
      return r ? { recipient_id: r.to_id, actor_id: r.from_id, kind: r.kind } : null;
    },
    build: async (p, ctx): Promise<Built | null> => {
      const id = String(p.recipient_id ?? "");
      if (!id) return null;
      const from = personName(ctx, (p.actor_id as string) ?? null);
      if (p.kind === "shift") {
        return {
          subject: "Your shift has started",
          heading: "Please start your shift in Kivu Daily",
          intro: `${esc(from)} reminds you: your planned shift has started, and Kivu Daily does not show you on it. If you are working, press "Start my shift". If you cannot come, call them now.`,
          inApp: `${from}: please start your shift in Kivu Daily`,
          recipients: [id],
          cta: { label: "Start my shift", query: "" },
        };
      }
      const open = (await rows<{ title: string; due_time: string | null; smart_total: number | null; smart_done: number | null; completed: boolean }>(
        ctx.db.from("tasks").select("title, due_time, smart_total, smart_done, completed").eq("user_id", id).eq("date", kigaliDay()).order("due_time"),
      )).filter((t) => !t.completed);
      if (!open.length) return null; // finished in the meantime
      const n = `${open.length} task${open.length === 1 ? "" : "s"}`;
      return {
        subject: `Reminder: ${n} still open today`,
        heading: `${n} still open today`,
        intro: `${esc(from)} reminds you of the work that is not finished yet. Tick each task when it is done.`,
        table: {
          head: ["Task", "Progress", "Due"],
          rows: open.map((t) => [esc(t.title), t.smart_total ? `${t.smart_done ?? 0} of ${t.smart_total}` : "Open", t.due_time ? t.due_time.slice(0, 5) : "Today"]),
        },
        inApp: `${from} reminds you: ${n} still open today`,
        recipients: [id],
        cta: { label: "Open my tasks", query: "page=tasks" },
      };
    },
  },

  // 10 minutes late: the head. 30 minutes: Administration (flag_late_shifts).
  shift_late: {
    kind: "event",
    sample: async (ctx) => {
      const [r] = await rows<{ agent_id: string; slot: string }>(ctx.db.from("call_center_rota").select("agent_id, slot").limit(1));
      return r ? { recipient_id: r.agent_id, agent_id: r.agent_id, slot: r.slot, minutes: 12, nobody: false } : null;
    },
    build: async (p, ctx): Promise<Built | null> => {
      const id = String(p.recipient_id ?? ""), agent = String(p.agent_id ?? "");
      if (!id || !agent) return null;
      const since = new Date(Date.now() - 4 * 3600_000).toISOString();
      const started = await rows<{ id: string }>(ctx.db.from("call_center_shifts").select("id").eq("agent_id", agent).gte("started_at", since).limit(1));
      if (started.length) return null; // started in the meantime
      const who = personName(ctx, agent), start = p.slot === "morning" ? "07:00" : p.slot === "afternoon" ? "15:00" : "23:00";
      return {
        subject: p.nobody ? `Nobody is on shift: ${who} has not started` : `${who} is ${p.minutes} minutes late`,
        heading: p.nobody ? "Nobody is on shift at the Call Center" : `${esc(who)} has not started the shift`,
        intro: `The shift started at ${start}, ${p.minutes} minutes ago. Call ${esc(who)}, and find someone to cover if they cannot come.`,
        inApp: `${p.nobody ? "Nobody is on shift. " : ""}${who} is ${p.minutes} minutes late for the ${start} shift`,
        recipients: [id],
        cta: { label: "Open Kivu Daily", query: "" },
      };
    },
  },

  driver_flag: {
    kind: "event",
    sample: async (ctx) => {
      const [f] = await rows<{ id: string; step: string; opened_by: string | null }>(ctx.db.from("driver_flags").select("id, step, opened_by").order("created_at", { ascending: false }).limit(1));
      return f ? { recipient_id: f.opened_by, flag_id: f.id, step: f.step, action: "opened" } : null;
    },
    build: async (p, ctx): Promise<Built | null> => {
      const id = String(p.recipient_id ?? "");
      const [f] = await rows<{ kind: string; plan_until: string | null; driver: { full_name: string; phone: string | null } | null; vehicle: { plate_number: string } | null; log: { note: string | null; by_id: string | null; at: string }[] }>(
        ctx.db.from("driver_flags").select("kind, plan_until, driver:drivers(full_name, phone), vehicle:vehicles(plate_number), log:driver_flag_log(note, by_id, at)").eq("id", String(p.flag_id)));
      if (!id || !f) return null;
      const who = f.driver?.full_name.trim() ?? "A driver", plate = f.vehicle?.plate_number ?? "no car recorded";
      const why = ({ app_money: "too little money through the app", complaint: "a complaint or behaviour", accident: "an accident or danger", not_found: "driver or car cannot be found", other: "another reason" } as Record<string, string>)[f.kind] ?? f.kind;
      const todo = ({
        help: "Call the driver, find out what blocks them, and agree a plan with a date.",
        check: "Decide: send this driver to Placide, or give more time.",
        placide: p.action === "approved" ? "Administration said yes: you can take the car. Record it when it is done." : p.action === "refused" ? "Administration said no to taking the car. Decide what to do with the driver." : "Meet the driver within two days and decide: continue, last warning, or take the car.",
        approve: "Placide asks to take this car. Say yes or no.",
        closed: p.action === "car_taken" ? "The car was taken. Agents must not send trips to this driver." : "This one is closed.",
      } as Record<string, string>)[String(p.step)] ?? "";
      const last = [...f.log].sort((a, b) => b.at.localeCompare(a.at))[0];
      return {
        subject: `${who} (${plate}): ${why}`,
        heading: `${esc(who)}, ${esc(plate)}`,
        intro: `Flagged for ${why}. ${todo}`,
        table: { head: ["", ""], rows: [["Phone", esc(f.driver?.phone ?? "Not recorded")], ["Last note", `${esc(last?.note ?? "None")}${last?.by_id ? ` (${esc(personName(ctx, last.by_id))})` : ""}`]] },
        inApp: `${who} (${plate}), ${why}. ${todo}`,
        recipients: [id],
        cta: { label: "Open the driver follow-up", query: "page=driver_follow_up" },
      };
    },
  },

  ask_answered: {
    kind: "event",
    sample: async (ctx) => {
      const [a] = await rows<{ id: string; from_id: string }>(ctx.db.from("md_asks").select("id, from_id").not("answered_at", "is", null).limit(1));
      return a ? { recipient_id: a.from_id, ask_id: a.id } : null;
    },
    build: async (p, ctx): Promise<Built | null> => {
      const [a] = await rows<{ text: string; answer: string | null }>(ctx.db.from("md_asks").select("text, answer").eq("id", String(p.ask_id)));
      if (!a?.answer) return null;
      return {
        subject: "Administration answered your request", heading: "Administration answered",
        intro: `You asked: “${esc(a.text)}”`, blocks: [{ heading: "The answer", text: esc(a.answer) }],
        inApp: `Administration answered: ${a.answer}`, recipients: [String(p.recipient_id)], cta: { label: "Open Kivu Daily", query: "" },
      };
    },
  },

  // A new colleague's step: day 1 late to them, day 2 to their head, day 3 to Administration.
  first_days_late: {
    kind: "event",
    sample: async (ctx) => {
      const [n] = await rows<{ profile_id: string }>(ctx.db.from("new_staff").select("profile_id").limit(1));
      return n ? { recipient_id: n.profile_id, person_id: n.profile_id, steps: [{ key: "handover", days: 1 }] } : null;
    },
    build: async (p, ctx): Promise<Built | null> => {
      const to = String(p.recipient_id ?? ""), person = String(p.person_id ?? "");
      const names: Record<string, string> = {
        tour: "Finish the tour with Mr. Kivu", details: "Fill in and send their details", on_time: "Start a shift on time", calls: "Save every call of one shift", handover: "Write a handover", meeting: "The first meeting",
        promise: "Keep the first promise", whole_shift: "One whole shift done right", score: "Look at their own score", one_on_one: "The private one-on-one",
      };
      const steps = (Array.isArray(p.steps) ? p.steps as { key: string; days: number }[] : []).filter((s) => names[s.key]);
      if (!to || !person || !steps.length) return null;
      const mine = to === person, who = personName(ctx, person), n = steps.length;
      const list = steps.map((s) => names[s.key].replace("their", mine ? "your" : "their"));
      return {
        subject: mine ? `Your first two weeks: ${n === 1 ? "one step is" : `${n} steps are`} late` : `${who} is new and needs help with ${n === 1 ? "one step" : `${n} steps`}`,
        heading: mine ? "Let us catch up" : `${esc(who)} needs help`,
        intro: mine ? "These steps are late. Do them today, and ask Mr. Kivu or your head if something stops you." : `Talk to ${esc(who)} today and find out what stops them.`,
        table: { head: ["Step", "Late"], rows: steps.map((s, i) => [esc(list[i]), `${s.days} day${s.days === 1 ? "" : "s"}`]) },
        inApp: mine ? `Late: ${list.join(", ")}` : `${who} is late with: ${list.join(", ")}`,
        recipients: [to],
        cta: { label: "Open Kivu Daily", query: mine ? "" : `page=first_days&p=${person}` },
      };
    },
  },
};
