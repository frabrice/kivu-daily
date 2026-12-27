import { ALL_DAYS, day, esc, hm, longDay, plural, RuleDef } from "./core.ts";
import type { Built, Ctx } from "./core.ts";

// Meeting rooms and the Studio (MD, 27 Dec 2026): meetings of tomorrow without
// a room, a meeting soon without one, a post that did not go out, an empty
// next week, and something serious on social media.

async function facts<T>(ctx: Ctx, what: string, id?: string): Promise<T> {
  const { data, error } = await ctx.db.rpc("rooms_facts", { p_what: what, p_id: id ?? null });
  if (error) throw new Error(error.message);
  return data as T;
}
interface Meeting { title: string; day: string; start: string; minutes: number; people: number; place: string | null; room: string | null; status: string; keeper: string | null; screen?: boolean }
const ROOMS = { label: "Write the rooms", query: "page=rooms" };
const APP = "Book it in the Norrsken Kigali House app, then write its number in Kivu Daily.";
// deno-lint-ignore require-await
const none = async () => null;

export const studioRules: Record<string, RuleDef> = {
  rooms_tomorrow: {
    kind: "scheduled", days: ALL_DAYS, at: hm(16),
    build: async (ctx) => {
      const l = await facts<Meeting[]>(ctx, "tomorrow");
      if (!l.length) return [];
      return [{
        subject: `${plural(l.length, "meeting")} tomorrow without a room`, heading: `${plural(l.length, "meeting")} tomorrow ${l.length === 1 ? "needs" : "need"} a room`, intro: APP,
        table: { head: ["Time", "Meeting", "People"], rows: l.map((m) => [esc(m.start), esc(m.title), `${m.people}${m.screen ? ", with a screen" : ""}`]) },
        inApp: `Tomorrow without a room: ${l.map((m) => `${m.start} ${m.title}`).join(", ")}`, cta: ROOMS,
      }];
    },
  },

  room_missing: {
    kind: "event", sample: none,
    build: async (p, ctx): Promise<Built | null> => {
      const m = await facts<Meeting | null>(ctx, "one", String(p.occurrence_id));
      if (!m || m.status !== "scheduled" || m.place !== "room" || m.room) return null;
      return {
        subject: `No room yet: ${m.title}, ${m.start}`, heading: `${esc(m.title)} has no room yet`, intro: `It starts at ${esc(m.start)}, for ${plural(m.people, "person", "people")}. ${APP}`,
        inApp: `${m.title} at ${m.start} has no room yet`, cta: ROOMS,
      };
    },
  },

  studio_late: {
    kind: "event", sample: none,
    // deno-lint-ignore require-await
    build: async (p): Promise<Built | null> => {
      const t = String(p.title ?? "A post"), id = String(p.post_id ?? "").replace(/[^0-9a-f-]/gi, "");
      return { subject: `Not posted yet: ${t}`, heading: `${esc(t)} is not posted yet`, intro: `It was for ${day(String(p.day))} and it has its yes. Post it now, or choose another day.`, inApp: `“${t}” had to go out. Post it now, or choose another day`, cta: { label: "Open the post", query: `page=studio&p=${id}` } };
    },
  },

  studio_week_empty: {
    kind: "event", sample: none,
    // deno-lint-ignore require-await
    build: async (p): Promise<Built | null> => {
      const n = Number(p.planned ?? 0), of = Number(p.of ?? 4);
      return { subject: `Next week has ${n} of ${of} posts`, heading: `Next week has ${n} of ${of} posts`, intro: `The week from ${longDay(String(p.week))} is not full. Ideas of the team wait in the Studio.`, inApp: `Social media: next week has ${n} of ${of} posts planned`, cta: { label: "Open the Studio", query: "page=studio" } };
    },
  },

  studio_alarm: {
    kind: "event", sample: none,
    // deno-lint-ignore require-await
    build: async (p): Promise<Built | null> => ({
      subject: "Something serious on social media", heading: "Something serious on social media", intro: `${esc(p.who ?? "The person in charge")} writes: ${esc(p.text ?? "")}<br><br>Nobody answers it before you decide what we say.`, inApp: `Social media, serious: ${String(p.text ?? "").slice(0, 160)}`, cta: { label: "Open the Studio", query: "page=studio" },
    }),
  },
};
