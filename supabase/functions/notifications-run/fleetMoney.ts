import { ALL_DAYS, Block, Built, Ctx, day, esc, hm, longDay, plural, RuleDef, rows, rwf } from "./core.ts";
import { isoWeekday, shiftDay } from "../_shared/depositRules.ts";

// The cars and their money (MD, 25 Dec 2026): a yes that is needed, the
// answer, the evening report that writes itself, and what must not be late.

const LINK: Record<string, [string, string]> = {
  approvals: ["Say yes or no", "page=fleet_approvals"], yes: ["Say yes or no", "page=approvals"], studio: ["Open the Studio", "page=studio"], studio_ideas: ["See the ideas", "page=studio&t=ideas"], rooms: ["Write the room", "page=rooms"], meetings: ["Open your meetings", "page=meeting"], rota: ["Open the shift plan", "page=call_center_rota"], suppliers: ["Open the suppliers", "page=fleet_suppliers"], expenses: ["Open the expenses", "page=fleet_expenses"],
  owners: ["Open the owners", "page=fleet_owners"], cars: ["Open the cars", "page=fleet_care"],
  fines: ["Open the fines", "page=fines_today"], driver_papers: ["Open the driver papers", "page=driver_papers"],
  messages: ["Open the messages", "page=messages"], write: ["Open the messages", "page=write"], owner_news: ["Open the owners' news", "page=owner_news"], news: ["Open the news", "page=news"],
  home: ["Open Kivu Daily", ""], driver_problems: ["Answer", "page=driver_problems"], driver_success: ["Open driver success", "page=driver_success"], applications: ["See the applications", "page=applications"], transport: ["Open transport", "page=transport"], riders: ["Check the papers", "page=transport&t=places"], riders_pay: ["Pay the riders", "page=transport&t=pay"], my_rides: ["Open your rides", "page=my_rides"],
};
interface Facts {
  collected: number; collected_week: number; spent: number; owners_paid: number; no_receipt: number; called: number; cars: number; checked: number;
  owners_late: { owner: string | null; plate: string | null; amount: number; day: string }[];
  stopped: { plate: string; state: string | null; since: string | null }[];
  repairs_late: { plate: string; due: string }[];
}
const STATE: Record<string, string> = { garage: "Garage", maintenance: "Service", battery: "Battery", accident: "Accident", fines: "Fines", looking: "Waiting for a driver", rest_day: "Rest day", other: "Other" };
const sunday = (d: string) => shiftDay(d, -(isoWeekday(d) % 7));

const tell: RuleDef = {
  kind: "event",
  sample: async (ctx) => { const md = ctx.profiles.find((p) => p.role === "managing_director"); return md ? { recipient_id: md.id, title: "Yes or no: 80,000 RWF for the garage", note: "RAK 000 X, new brakes", link: "approvals" } : null; },
  // deno-lint-ignore require-await
  build: async (p): Promise<Built | null> => {
    const to = String(p.recipient_id ?? ""), title = String(p.title ?? ""), note = String(p.note ?? "");
    if (!to || !title) return null;
    const post = String(p.link).startsWith("studio_p:") ? String(p.link).slice(9).replace(/[^0-9a-f-]/gi, "") : "";
    const [label, query] = post ? ["Open the post", `page=studio&p=${post}`] : LINK[String(p.link)] ?? ["Open Kivu Daily", ""];
    return { subject: title, heading: esc(title), intro: esc(note), inApp: note ? `${title}. ${note}` : title, recipients: [to], cta: { label, query } };
  },
};

/** What the owners still need this week: the payments due, and the older ones already said yes to. */
async function ownersNeed(ctx: Ctx): Promise<{ need: number; n: number }> {
  const from = sunday(ctx.today), to = shiftDay(from, 6);
  const [open, items] = await Promise.all([
    rows<{ id: string; amount: number; transaction_date: string }>(ctx.db.from("finance_transactions").select("id, amount, transaction_date").eq("type", "vehicle_owner_payment").in("status", ["pending", "checked"]).lte("transaction_date", to)),
    rows<{ transaction_id: string; status: string; deduct: number; pay_on: string | null }>(ctx.db.from("owner_pay_items").select("transaction_id, status, deduct, pay_on").in("status", ["sent", "approved", "claimed"])),
  ]);
  const by = new Map(items.map((i) => [i.transaction_id, i]));
  const due = open.filter((t) => { const i = by.get(t.id); return i ? i.status === "sent" || (i.status === "approved" && (i.pay_on ?? "") <= to) : t.transaction_date >= from; });
  return { need: due.reduce((s, t) => s + Number(t.amount) - Number(by.get(t.id)?.deduct ?? 0), 0), n: due.length };
}

export const fleetMoneyRules: Record<string, RuleDef> = {
  fleet_ask: tell,
  fleet_answer: tell,

  fleet_evening: {
    kind: "scheduled", days: ALL_DAYS, at: hm(18, 30),
    build: async (ctx) => {
      const { data, error } = await ctx.db.rpc("fleet_day_facts", { p_day: ctx.today });
      if (error) throw new Error(error.message);
      const f = data as Facts;
      const late = f.owners_late, off = f.stopped;
      const blocks: Block[] = [];
      if (late.length) blocks.push({ heading: "Owners not paid on their day", table: { head: ["Owner", "Car", "Since", "Amount"], align: ["left", "left", "left", "right"], rows: late.map((o) => [esc(o.owner ?? "—"), esc(o.plate ?? "—"), day(o.day), rwf(Number(o.amount))]), tones: late.map(() => "danger") } });
      if (off.length) blocks.push({ heading: "Cars not earning", table: { head: ["Car", "Why", "Since"], rows: off.map((c) => [esc(c.plate), c.state ? STATE[c.state] ?? "Stopped" : "No driver", c.since ? day(c.since) : "—"]) } });
      const small = [
        f.repairs_late.length ? `Should be back from the garage: ${f.repairs_late.map((r) => esc(r.plate)).join(", ")}.` : "",
        f.no_receipt ? `${plural(f.no_receipt, "expense")} without a receipt.` : "", `${plural(f.called, "driver")} called today about payments.`, `${f.checked} of ${f.cars} cars checked this week.`,
      ].filter(Boolean).join(" ");
      blocks.push({ heading: "Also", text: small });
      return [{
        subject: `Cars and money, ${longDay(ctx.today)}: ${rwf(Number(f.collected))} in`, heading: "Cars and money today", intro: longDay(ctx.today),
        stats: [{ label: "Collected", value: rwf(Number(f.collected)), sub: `${rwf(Number(f.collected_week))} this week` }, { label: "Paid to owners", value: rwf(Number(f.owners_paid)) }, { label: "Expenses", value: rwf(Number(f.spent)) }, { label: "Cars not earning", value: String(off.length), tone: off.length ? "warning" : "good" }],
        blocks, cta: { label: "Open cars and money", query: "page=fleet_home" },
        inApp: `Today: ${rwf(Number(f.collected))} in, ${rwf(Number(f.spent) + Number(f.owners_paid))} out${late.length ? `, ${plural(late.length, "owner")} not paid` : ""}${off.length ? `, ${plural(off.length, "car")} not earning` : ""}`,
      }];
    },
  },

  // Tuesday noon: the money of the last seven days against what the owners need.
  fleet_owners_short: {
    kind: "scheduled", days: [2], at: hm(12),
    build: async (ctx, force) => {
      const from = shiftDay(ctx.today, -6);
      const [{ need, n }, inn, spent, paid] = await Promise.all([
        ownersNeed(ctx),
        rows<{ amount: number }>(ctx.db.from("driver_deposits").select("amount").gte("paid_date", from)),
        rows<{ amount: number }>(ctx.db.from("expenses").select("amount").eq("status", "paid").gte("spent_on", from)),
        rows<{ amount: number; deduct: number }>(ctx.db.from("owner_pay_items").select("amount, deduct").eq("status", "paid").gte("paid_on", from)),
      ]);
      const sum = (l: { amount: number; deduct?: number }[]) => l.reduce((s, x) => s + Number(x.amount) - Number(x.deduct ?? 0), 0);
      const have = sum(inn) - sum(spent) - sum(paid), short = need - have;
      if (!n || (short <= 0 && !force)) return [];
      return [{
        subject: `Owners this week: ${rwf(Math.max(0, short))} is missing`, heading: "Not enough money for the owners yet",
        intro: "Decide today who is paid on which day. An owner who is paid later must hear it before their day, with the new date.",
        stats: [{ label: "Owners need", value: rwf(need), sub: plural(n, "payment") }, { label: "Left from the last 7 days", value: rwf(have), sub: "collected, less expenses and owners paid" }, { label: "Missing", value: rwf(Math.max(0, short)), tone: "danger" }],
        inApp: `Owners need ${rwf(need)} this week and ${rwf(Math.max(0, short))} is missing. Tell each owner before their day.`, cta: { label: "Open the owners", query: "page=fleet_owners" },
      }];
    },
  },

  // 30, 14 and 3 days before, the day itself, and every Monday once ended.
  fleet_papers: {
    kind: "scheduled", days: ALL_DAYS, at: hm(8),
    build: async (ctx, force) => {
      const { data, error } = await ctx.db.rpc("car_papers");
      if (error) throw new Error(error.message);
      const left = (d: string) => Math.round((Date.parse(d) - Date.parse(ctx.today)) / 864e5);
      const all = ((data ?? []) as { plate: string; kind: string; ends_on: string | null }[]).filter((p) => p.ends_on).map((p) => ({ ...p, left: left(p.ends_on!) }));
      const due = all.filter((p) => force ? p.left <= 30 : [30, 14, 3, 0].includes(p.left) || (p.left < 0 && isoWeekday(ctx.today) === 1));
      if (!due.length) return [];
      const name = (k: string) => k === "insurance" ? "Insurance" : k === "control" ? "Contrôle technique" : "RURA licence";
      return [{
        subject: `Car papers: ${plural(due.length, "paper")} to renew`, heading: "Renew these papers",
        intro: "Add the new paper with its photo in Kivu Daily. A car whose insurance has ended must not drive.",
        table: { head: ["Car", "Paper", "Ends"], rows: due.map((p) => [esc(p.plate), name(p.kind), p.left < 0 ? `Ended ${day(p.ends_on)}` : p.left === 0 ? "Today" : `${day(p.ends_on)}, ${plural(p.left, "day")}`]), tones: due.map((p) => p.left <= 3 ? "danger" : "warning") },
        inApp: `Renew: ${due.slice(0, 4).map((p) => `${p.plate} ${name(p.kind).toLowerCase()}`).join(", ")}${due.length > 4 ? ` and ${due.length - 4} more` : ""}`, cta: { label: "Open the papers", query: "page=car_papers" },
      }];
    },
  },
};
