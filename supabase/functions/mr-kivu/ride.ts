// Booking a ride from the staff chat on WhatsApp (26 Dec 2026). Mr. Kivu
// understands the request in any language and starts the booking himself, so
// nobody needs special words. This only STARTS it: the WhatsApp function
// (mr-kivu-whatsapp) sends the steps, and the person confirms with a button.
export type RideAsk = { destination?: string; pickup?: string; language?: string; use_home?: boolean; when?: string; later?: boolean };

export const BOOK_RIDE_TOOL = {
  name: "book_ride",
  description: "Start booking a Kivu Ride car for the person writing, in this WhatsApp chat. Call it straight away whenever they themselves want to go somewhere, in any language and any words, typed or from a voice note: \"I need a ride\", \"nshaka kujya i Nyamirambo\", \"njyana mu mujyi\", \"nkeneye imodoka\", \"je veux aller à Remera\", \"nataka kwenda Kimironko\", \"I'm late for the airport\". Also call it when they are in the middle of a booking and give or change the destination or the time. Never ask them to write special words first, and never ask for the pickup place, the car or the phone: buttons sent right after your reply do that, and nothing is booked until they press Book it. Do NOT call it for questions about rides, drivers, cars or trips, or how booking works.",
  input_schema: {
    type: "object",
    properties: {
      destination: { type: "string", description: "The place only, without the rest of the sentence. Correct an obvious slip or a misheard name (\"Nyamirambusa\" is Nyamirambo): they choose the exact place from a list next. Leave out if not said." },
      pickup: { type: "string", description: "Only if they said where to be picked up in words (\"from Kigali Heights\", \"mvuye i Remera\"): the place only. Leave out if not said or \"here\": they send their location with a button." },
      language: { type: "string", enum: ["rw", "en", "fr"], description: "The language they are writing in: the booking steps are sent in it. rw = Kinyarwanda." },
      use_home: { type: "boolean", description: "true if they want to go home." },
      when: { type: "string", description: "Only for a ride later: Kigali day and time written as \"24 Dec 07:30\". If they gave a day but no time, leave it out and set later. Leave out for a ride now." },
      later: { type: "boolean", description: "true when they want it later but gave no clear time." },
    },
    additionalProperties: false,
  },
};

export function cleanRide(input: unknown): RideAsk {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const text = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
  return { destination: text(i.destination, 120), pickup: text(i.pickup, 120), language: text(i.language, 2), use_home: i.use_home === true || undefined, when: text(i.when, 60), later: i.later === true || undefined };
}

// In Kivu Daily there are no booking buttons, so staff use Dispatch there.
export function runBookRide(input: unknown, channel?: string): { result: Record<string, unknown>; card?: Record<string, unknown> } {
  if (channel !== "whatsapp") return { result: { error: "Rides can't be booked in this chat. Link them to [Dispatch](/dispatch), or they can write to you on WhatsApp." } };
  return {
    result: { ok: true, note: "NOTHING IS BOOKED YET: the next booking step is sent right after your reply. Reply with one short friendly line only, in their language. Never say it is booked." },
    card: { kind: "ride", ...cleanRide(input) },
  };
}
