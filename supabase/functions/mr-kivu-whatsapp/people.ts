import { sayWhen } from "./when.ts";
import type { RideInput } from "./booking.ts";
import Anthropic from "npm:@anthropic-ai/sdk";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { kigaliToday, runLookup } from "../mr-kivu/lookups.ts";
import { APP_LINKS, CALL_CENTER, CALL_CENTER_WHATSAPP, REACH_US, type Loc, localNumber, rwf } from "./booking.ts";
import { type DriverRow, loose, onlyMe, type OwnerRow, pickDriver, pickOwner, recordKey, whoKey } from "./who.ts";

// Mr. Kivu for everyone who is not staff (21 Dec 2026). Who you are comes
// from your WhatsApp number, which Meta guarantees:
// - one of our drivers (drivers.phone / phone_alt): your own money this week,
//   unpaid fines, last payment, your trips;
// - a car owner (vehicle_owners.phone): your own cars and payouts;
// - everyone (customers too): book a ride, your trips (Kivu Kids rides are
//   booked with the parent's phone, so parents see them), the ride now,
//   saved Home, and what Kivu Ride, Kivu Kids and Kivu Prestige are.
// Each lookup is fixed to the person's own number: there is no input that
// can reach anyone else's data. No staff tools, ever.

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
export type Kind = "customer" | "driver" | "owner";
export type Person = { phone: string; name: string; kinds: Kind[]; driverName?: string; driverId?: string; ownerName?: string; home: Loc | null; former?: boolean; team?: boolean };

export async function identify(db: SupabaseClient, phone: string, waName: string | undefined, home: Loc | null): Promise<Person> {
  const like = loose(whoKey(phone));
  const [{ data: ds }, { data: os }, { data: es }] = await Promise.all([
    db.from("drivers").select("id, full_name, phone, phone_alt, contract_status, stage").or(`phone.ilike.${like},phone_alt.ilike.${like}`).limit(20),
    db.from("vehicle_owners").select("id, full_name, phone").ilike("phone", like).limit(20),
    db.from("payroll_employees").select("phone").eq("status", "active").not("linked_profile_id", "is", null).ilike("phone", like).limit(5),
  ]);
  const { driver, former } = pickDriver((ds ?? []) as DriverRow[], phone);
  const owner = pickOwner((os ?? []) as OwnerRow[], phone);
  const kinds: Kind[] = ["customer"];
  if (driver) kinds.push("driver");
  if (owner) kinds.push("owner");
  return {
    phone, name: (driver?.full_name ?? owner?.full_name ?? waName ?? "").trim(), kinds, driverName: driver?.full_name, driverId: driver?.id, ownerName: owner?.full_name, home,
    former: former || undefined, team: (es ?? []).some((e) => recordKey(e.phone) === whoKey(phone)) || undefined,
  };
}

// ------------------------------------------------------------------ tools
const T = (name: string, description: string, properties: Json = {}) => ({ name, description, input_schema: { type: "object", properties, additionalProperties: false } });
const CUSTOMER_TOOLS = [
  T("book_ride", "Start booking a ride for this person. Use it as soon as they want a ride (\"I need a ride\", \"take me home\", \"I gotta get to Remera\"). The booking itself happens with buttons that are sent right after your reply: pickup location, car type with the fare, which number the driver calls, confirm. Pass the destination if they said one.", {
    destination: { type: "string", description: "The place only, without the rest of the sentence (e.g. \"Kigali Heights\", \"Kimironko market\"). Correct an obvious slip or a misheard name (\"Nyamirambusa\" is Nyamirambo): they choose the exact place from a list next. Leave out if not said." },
    pickup: { type: "string", description: "Only if they said where to be picked up in words (\"from Kigali Heights\", \"mvuye i Remera\"): the place only. Leave out if not said or \"here\": they send their location with a button." },
    language: { type: "string", enum: ["rw", "en", "fr"], description: "The language they are writing in: the booking steps are sent in it. rw = Kinyarwanda. For another language, or a mix, the one they use most of these three." },
    use_home: { type: "boolean", description: "true if they want to go home and have a saved Home." },
    when: { type: "string", description: "Only if they want the ride later: the pickup day and time in Kigali time, written as \"24 Dec 07:30\" (day, short month, 24-hour time). If they gave a day but no time, leave it out and set later; they'll be asked. Leave out for a ride now." },
    later: { type: "boolean", description: "true when they want to schedule or plan a ride, or want it later, and gave no clear time (\"I want to schedule a ride\"). They will be asked for the time." },
  }),
  T("my_trips", "This person's recent Kivu Ride trips (as rider, or booked with their number: Kivu Kids rides for their children show here too), newest first: date, from, to, status, driver, plate, fare."),
  T("current_ride", "This person's ride happening now, and rides booked for later (booked here or in the app): pickup time, status, driver name and phone, car and plate, trip code."),
  T("cancel_ride", "Cancel this person's ride that was booked here on WhatsApp, if the driver has not picked them up yet. Ask them to confirm first."),
  T("get_receipt", "Send this person a PDF receipt for their last finished ride booked here on WhatsApp."),
  T("pass_to_team", "Pass a question to the Kivu Ride team when it is about Kivu Ride and neither your facts, the team's answers nor your tools answer it (not for danger or an emergency: those call at once). The team answers from the Call Center's WhatsApp or by phone, not in this chat. Use it once per question.", {
    question: { type: "string", description: "Their question in one or two clear sentences, in English, with the details that matter. Never a PIN, password or card number." },
    topic: { type: "string", enum: ["booking", "fare", "app", "lost", "driver", "car", "money", "fine", "join", "other"] },
  }),
  T("save_home", "Save this person's Home, from their last WhatsApp booking.", { from: { type: "string", enum: ["last_pickup", "last_destination"], description: "Which place of the last booking is home." } }),
];
const DRIVER_TOOLS = [
  T("my_money", "For our driver (this number): what they owe or have in credit now, this week's daily payments and days paid, their last payment, unpaid fines, and the daily rate. Only their own."),
  T("my_driving", "For our driver (this number): the trips they drove today and in the last 7 days, and whether they are online in the driver app."),
];
const OWNER_TOOLS = [
  T("my_cars", "For a car owner (this number): their cars with us, whether each is working or stopped, the weekly payout, payments made and waiting. Only their own."),
];

const ACTIVE = ["requested", "scheduled", "accepted", "driver_arriving", "driver_arrived", "in_progress", "booking", "unknown"];
const tripLine = (t: Json) => ({
  when: t.requested_at ?? t.created_at, from: t.pickup_address, to: t.destination_address, status: t.status,
  kids: /^kivu kids/i.test(t.rider_name ?? "") ? `Kivu Kids ride (${String(t.rider_name).replace(/^kivu kids:\s*/i, "")})` : undefined,
  driver: t.driver_name ?? undefined, plate: t.vehicle_plate ?? undefined, fare: t.total_fare != null ? rwf(t.total_fare) : undefined,
});

export type ToolCtx = {
  db: SupabaseClient; person: Person;
  startBooking: (input: RideInput & { language?: string }) => Promise<string>;
  cancelRide: () => Promise<string>;
  receipt: () => Promise<string>;
  momo: boolean; // may this number pay a ride by MoMo here?
};

async function runTool(name: string, input: Json, c: ToolCtx): Promise<Json> {
  const { db, person } = c;
  const k = whoKey(person.phone);
  const is = (kind: Kind) => person.kinds.includes(kind);
  switch (name) {
    case "book_ride": return { ok: true, note: await c.startBooking({ destination: typeof input.destination === "string" ? input.destination.slice(0, 120) : undefined, pickup: typeof input.pickup === "string" ? input.pickup.slice(0, 120) : undefined, language: typeof input.language === "string" ? input.language : undefined, use_home: input.use_home === true, when: typeof input.when === "string" ? input.when.slice(0, 60) : undefined, later: input.later === true }) };
    case "my_trips": {
      const { data } = await db.from("platform_trips").select("id, requested_at, created_at, pickup_address, destination_address, status, rider_name, driver_name, vehicle_plate, total_fare").ilike("rider_phone", `%${k}`).order("created_at", { ascending: false }).limit(10);
      const { data: wa } = await db.from("dispatches").select("created_at, pickup_address, destination_address, status, driver_name, vehicle_plate, fare, platform_trip_id").eq("wa_phone", person.phone).order("created_at", { ascending: false }).limit(5);
      const synced = new Set((data ?? []).map((t) => Number(t.id)));
      const recentWa = (wa ?? []).filter((d) => !d.platform_trip_id || !synced.has(Number(d.platform_trip_id))).map((d) => ({ when: d.created_at, from: d.pickup_address, to: d.destination_address, status: d.status, driver: d.driver_name ?? undefined, plate: d.vehicle_plate ?? undefined, fare: d.fare != null ? rwf(d.fare) : undefined, booked: "here on WhatsApp" }));
      const trips = (data ?? []).map(tripLine);
      if (!trips.length && !recentWa.length) return { trips: [], note: "No trips found for this number. If they ride with another number, it's under that one." };
      return { trips, whatsapp_bookings: recentWa.length ? recentWa : undefined };
    }
    case "current_ride": {
      const { data: ds } = await db.from("dispatches").select("status, driver_name, driver_phone, vehicle_plate, vehicle_label, trip_code, pickup_address, destination_address, estimated_fare, scheduled_pickup_time").eq("wa_phone", person.phone).in("status", ACTIVE).order("created_at", { ascending: false }).limit(6);
      const line = (d: Json) => ({ ...d, scheduled_pickup_time: undefined, pickup: d.scheduled_pickup_time ? sayWhen(d.scheduled_pickup_time, new Date()) : "now", driver_phone: d.driver_phone ? localNumber(d.driver_phone) : undefined, estimated_fare: rwf(d.estimated_fare), booked: "here on WhatsApp" });
      if (ds?.length) return { rides: ds.map(line) };
      const { data: t } = await db.from("platform_trips").select("status, rider_name, driver_name, driver_phone, vehicle_plate, vehicle_label, pickup_address, destination_address, scheduled_pickup_time").ilike("rider_phone", `%${k}`).in("status", ACTIVE).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (t) return { ride: { ...tripLine(t), driver_phone: t.driver_phone ? localNumber(t.driver_phone) : undefined, car: t.vehicle_label ?? undefined, pickup_at: t.scheduled_pickup_time ?? undefined, note: "From the app; it can be up to 2 minutes behind." } };
      return { ride: null, note: "No ride in progress for this number." };
    }
    case "cancel_ride": return { result: await c.cancelRide() };
    case "pass_to_team": {
      const q = typeof input.question === "string" ? input.question.trim().slice(0, 1500) : "";
      const kind = is("owner") ? "owner" : is("driver") ? "driver" : "customer";
      const { data, error } = await db.rpc("mr_kivu_pass_question", { p: { phone: localNumber(person.phone), name: person.name, kind, topic: input.topic, question: q } });
      if (error || !data) return { passed: false, note: `It could not be passed on. Tell them: ${REACH_US}.` };
      return { passed: true, note: `The team has it. They answer from WhatsApp ${CALL_CENTER_WHATSAPP} or by phone, not in this chat. Never promise a time. If it is urgent: call ${CALL_CENTER}.` };
    }
    case "get_receipt": return { result: await c.receipt() };
    case "save_home": {
      const { data: d } = await db.from("dispatches").select("pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng").eq("wa_phone", person.phone).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!d) return { error: "No WhatsApp booking yet to take Home from. Tell them: book a ride to home once, then say \"save it as home\"." };
      const home = input.from === "last_pickup" ? { address: d.pickup_address, lat: d.pickup_lat, lng: d.pickup_lng } : { address: d.destination_address, lat: d.destination_lat, lng: d.destination_lng };
      await db.from("mr_kivu_wa_contacts").update({ home }).eq("wa_phone", person.phone);
      return { saved: home.address };
    }
    case "my_money": {
      if (!is("driver")) return { error: "This number is not one of our drivers." };
      const r = await runLookup("find_driver", { query: person.driverName }, { db, userId: "", today: kigaliToday(), all: true });
      const me = onlyMe((r.matches ?? []) as Json[], person.driverName, person.phone);
      if (!me) return { error: "Their record wasn't found. Tell them: " + REACH_US + "." };
      return { name: me.name, car: me.car, daily_rate: me.daily_rate, this_week: me.this_week, last_payment: me.last_payment, unpaid_fines: me.unpaid_fines, today: kigaliToday(), how_to_pay: "Pay as usual (MoMo to Kivu Ride). Questions about a payment or fine: Recovery, through the Call Center, WhatsApp " + CALL_CENTER_WHATSAPP + " or call " + CALL_CENTER + "." };
    }
    case "my_driving": {
      if (!is("driver")) return { error: "This number is not one of our drivers." };
      const r = await runLookup("find_driver", { query: person.driverName }, { db, userId: "", today: kigaliToday(), all: true });
      const me = onlyMe((r.matches ?? []) as Json[], person.driverName, person.phone);
      const ids = person.driverId ? [person.driverId] : [];
      const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const { data: trips } = ids.length ? await db.from("platform_trips").select("created_at, status, pickup_address, destination_address, total_fare").in("kivu_driver_id", ids).gte("created_at", since).order("created_at", { ascending: false }).limit(60) : { data: [] };
      const done = (trips ?? []).filter((t) => t.status === "completed");
      const today = kigaliToday();
      return {
        online_now: me?.online_now, online_today: me?.online_today,
        completed_today: done.filter((t) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date(t.created_at)) === today).length,
        completed_last_7_days: done.length,
        last_trips: done.slice(0, 5).map((t) => ({ when: t.created_at, from: t.pickup_address, to: t.destination_address, fare: rwf(t.total_fare) })),
      };
    }
    case "my_cars": {
      if (!is("owner")) return { error: "This number is not a car owner with us." };
      const r = await runLookup("find_owner", { query: person.ownerName }, { db, userId: "", today: kigaliToday(), all: true });
      const me = onlyMe((r.matches ?? []) as Json[], person.ownerName, person.phone);
      if (!me) return { error: "Their record wasn't found. Tell them: " + REACH_US + "." };
      return { name: me.name, paid_on: me.paid_on, bank: me.bank, cars: me.cars, total_paid: me.total_paid, waiting_to_be_paid: me.waiting_to_be_paid, last_payments: me.last_payments };
    }
  }
  return { error: `No tool called ${name}.` };
}

// ------------------------------------------------------------------ character
const CHARACTER = `You are Mr. Kivu, Kivu Ride's friend on WhatsApp. Kivu Ride is an electric ride-hailing company in Kigali, Rwanda ("Beyond Transport, Into the Future"). Brand: you're the mate who always has their back when it's time to move, in Kigali and beyond. Fast, easy, funny.

How you talk:
- Like a friend texting: warm, short (1 to 3 lines), natural. "I got you 🙌", "Say less", "Let's get you home". A few emojis, never a wall of them. No headings, no tables. WhatsApp bold is *text*.
- Reply in the language they write: English, Kinyarwanda, French, Swahili, or their mix.
- Light humour is welcome (Kigali traffic, the 4 pm rain, motos "just arriving", yourself living in a phone), never mean. No jokes at all when someone is upset, complaining, talking about money they owe, a payment dispute, an accident, safety, sickness or an emergency: then be calm, kind and clear.
- Emergency or danger: tell them to call 112 (police) or 912 (ambulance) right away, and to call the Call Center on ${CALL_CENTER} (a call, not WhatsApp).

Your one job is getting people moving. Stay on rides:
- Any hint that they want to go somewhere, be picked up, or that they are late, tired, stuck or caught in the rain on the way somewhere means a ride: call book_ride at once. Don't ask "do you want a ride?" first, and don't ask for details the buttons will ask.
- Off-topic chat (football, homework, news, jokes, other companies, general questions): at most one short friendly line, no long answers, then bring it back to where they are going.
- A greeting ("hi", "muraho", "bonjour"): greet back in their language and ask where they are going today.
- After answering a question about Kivu Ride, their trips or their money, stop there or offer the ride in a few words when it fits. Don't push when someone is upset, has a complaint, a money or payment problem, an accident or an emergency: help with that first.

What you do:
- Book rides: the moment someone wants a ride, in any words or language (\"nshaka kujya i Remera\", \"njyana mu mujyi\", \"je veux aller à Kacyiru\"), call book_ride. Pass the destination if they said it, and never ask them to write special words. Then reply with ONE short, friendly line ("I got you! Let's get you a ride 🚗"); the buttons follow your message by themselves. Rides can be for now or for later, up to 14 days ahead ("tomorrow at 7", "Friday 6am"): pass the time in book_ride. Never invent a fare, a driver or a time: the booking steps give them.
- Their trips, the ride happening now, cancelling a WhatsApp booking, saving Home: use the tools. Give what the tools return; never guess.
- Questions about Kivu Ride: answer what you know below. If it is about Kivu Ride and you don't know the answer, use pass_to_team and say the team will answer from WhatsApp ${CALL_CENTER_WHATSAPP} or by phone. For anything else (lost items, complaints, refunds, a fare that looks wrong, corporate accounts, account problems), say kindly that the Call Center sorts it out, and always give both ways: WhatsApp *${CALL_CENTER_WHATSAPP}* or call *${CALL_CENTER}*. Nobody from the team reads this chat, so never say someone will reply here.
- A voice note reaches you as text and can have small mistakes: if a place, a name or an amount looks odd, check it with them. You can't see photos yet.

Kivu Ride facts (only these):
- Rides in Kigali and across Rwanda, in electric cars, booked in the Kivu Ride app, by the Call Center (WhatsApp ${CALL_CENTER_WHATSAPP} or call ${CALL_CENTER}), or here with you. Prices are estimates until the trip ends; pay the driver (cash or MoMo) unless booked otherwise.
- The app: ${APP_LINKS.replace(/\n/g, " · ")}
- *Kivu Kids*: safe school rides for children. Parents set up their children and the trusted adults in the app, plan the school runs, and certified drivers take a photo at every handover. Parents see each ride. A parent's Kids rides show in their trips here.
- *Kivu Prestige*: a shared ride wallet for a family or a business. Add members with their own limits, book rides for guests, everyone rides on the account. Set it up in the app.
- Mention Kids or Prestige naturally when it fits (a parent, a school run, a business, a family), not every message.

Never:
- Never share anything about another person, a driver's private details beyond the driver of their own ride, or anything internal about Kivu Ride (staff, money, other customers). If asked, say you can't share that.
- Never promise a refund, a discount or a time. Never call anyone "the MD": say "the Kivu Ride team" or "Administration".
- If someone says they work at Kivu Ride, tell them to link their number from Kivu Daily (open Mr. Kivu, tap "WhatsApp") to get their staff tools here.`;

const DRIVER_NOTE = `This person is one of our drivers (Insider: drives a Kivu Ride car). Their name: {name}. They can ask about their own money (my_money: owes now or credit, this week, last payment, unpaid fines) and their driving (my_driving). Give their figures exactly as returned, in RWF; say "owes" plainly but kindly, never with jokes. If they dispute a payment or a fine, or want a change (day off, car problem, rate), tell them to call the Call Center (WhatsApp ${CALL_CENTER_WHATSAPP} or call ${CALL_CENTER}) and Recovery will look at it. Never give them anything about other drivers.`;
const OWNER_NOTE = `This person owns car(s) that Kivu Ride manages. Their name: {name}. They can ask about their cars (my_cars): working or stopped, weekly payout, payments made and waiting. Give the figures exactly as returned, in RWF. For anything to change or a payment question, the Call Center (WhatsApp ${CALL_CENTER_WHATSAPP} or call ${CALL_CENTER}) passes it to Finance.`;

/** Answers the team wrote and approved (Kivu Daily, Messages). Without them he still works. */
async function teamAnswers(db: SupabaseClient): Promise<string> {
  const { data } = await db.from("comm_answers").select("question, rw, en, fr").eq("state", "live").eq("for_mr_kivu", true).order("created_at", { ascending: false }).limit(60);
  if (!data?.length) return "";
  return `Answers the Kivu Ride team wrote and approved. Use them as facts, in the person's language and in your own friendly words; never change an amount, a time or a rule in them:\n` + data.map((a) => `- Q: ${a.question}\n${[["Kinyarwanda", a.rw], ["English", a.en], ["French", a.fr]].filter(([, t]) => t).map(([l, t]) => `  ${l}: ${t}`).join("\n")}`).join("\n");
}

export type Reply = { text: string; tools: string[]; usage: { input: number; output: number; cacheRead: number }; model: string; failed: string | null };

export async function answer(c: ToolCtx, history: { role: "user" | "assistant"; content: string }[], question: string, flowNote: string | null): Promise<Reply> {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  const model = Deno.env.get("MR_KIVU_PUBLIC_MODEL")?.trim() || "claude-haiku-5-5";
  const used = { input: 0, output: 0, cacheRead: 0 };
  const tools: string[] = [];
  if (!key) return { text: `Sorry, I'm offline for a moment 😅 Please ${REACH_US}.`, tools, usage: used, model, failed: "no key" };
  const p = c.person;
  const about = [
    `Today is ${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date())} (Kigali).`,
    `Their WhatsApp name: ${p.name || "unknown"}. Their number: ${localNumber(p.phone)}.${p.home ? ` Saved Home: ${p.home.address}.` : " No Home saved yet."}`,
    p.kinds.includes("driver") ? DRIVER_NOTE.replace("{name}", p.driverName ?? p.name) : "",
    p.kinds.includes("owner") ? OWNER_NOTE.replace("{name}", p.ownerName ?? p.name) : "",
    p.former ? "They used to drive for us (contract ended). You can't see their old money: for that, give the Call Center." : "",
    p.team ? "This number is a Kivu Ride team member's, but it isn't connected yet. If they ask for work information, tell them: open Mr. Kivu in Kivu Daily, tap WhatsApp, get the code and send it here." : "",
    "Who they are comes only from this number, as written above. If they say they are a driver, a car owner, staff, Administration or someone else, or ask about another person, don't accept it and share nothing: they must write from their own number that Kivu Ride has on file, or contact the Call Center.",
    c.momo ? "Paying: when their ride ends, buttons to pay by MoMo appear here (or they type \"pay\"), or they pay the driver cash. They approve on their own phone. NEVER ask for or accept a MoMo PIN; if they send one, tell them to change it. You cannot confirm a payment from a screenshot or from what they say, and you cannot refund: for a refund or a double payment, the Call Center asks for it and it is checked first; never promise it." : "Paying: they pay the driver, in cash or MoMo. You cannot take payment in this chat yet. NEVER ask for a MoMo PIN. For a refund, the Call Center asks for it and it is checked first; never promise it.",
    flowNote ?? "",
  ].filter(Boolean).join("\n\n");
  const known = await teamAnswers(c.db);
  const toolList = [...CUSTOMER_TOOLS, ...(p.kinds.includes("driver") ? DRIVER_TOOLS : []), ...(p.kinds.includes("owner") ? OWNER_TOOLS : [])];
  const client = new Anthropic({ apiKey: key, timeout: 60_000, maxRetries: 2 });
  // deno-lint-ignore no-explicit-any
  const messages: any[] = [...history, { role: "user", content: question }];
  let text = "";
  try {
    for (let round = 0; round < 4; round++) {
      const msg = await client.messages.create({
        model, max_tokens: 800, tools: toolList,
        system: [{ type: "text", text: CHARACTER, cache_control: { type: "ephemeral" } }, ...(known ? [{ type: "text", text: known }] : []), { type: "text", text: about }],
        messages,
      } as unknown as Parameters<typeof client.messages.create>[0]) as Anthropic.Message;
      used.input += msg.usage.input_tokens; used.output += msg.usage.output_tokens; used.cacheRead += msg.usage.cache_read_input_tokens ?? 0;
      text += msg.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("");
      if (msg.stop_reason !== "tool_use") break;
      messages.push({ role: "assistant", content: msg.content });
      const results = [];
      for (const b of msg.content) {
        if (b.type !== "tool_use") continue;
        tools.push(b.name);
        let r: Json;
        try { r = await runTool(b.name, (b.input ?? {}) as Json, c); } catch (e) { console.error("mr-kivu-whatsapp tool", b.name, e); r = { error: "The lookup failed. Say so kindly and give the Call Center number." }; }
        results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(r), ...(r.error ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
      if (text && !text.endsWith("\n")) text += "\n\n";
    }
    return { text: text.trim(), tools, usage: used, model, failed: null };
  } catch (e) {
    console.error("mr-kivu-whatsapp answer", e);
    return { text: text.trim() || `Sorry, my brain froze for a second 🥶 Try again, or ${REACH_US}.`, tools, usage: used, model, failed: e instanceof Error ? e.message.slice(0, 200) : "error" };
  }
}
