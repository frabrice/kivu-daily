import type { Ctx } from "./lookups.ts";

// Mr. Kivu's actions: he fills in a form, he never saves it. Each tool here
// checks the asker may do the job and looks for duplicates, then hands the
// filled-in form back as a "card" that the chat shows under his answer. The
// person checks it and presses Save; the browser then saves it exactly like
// the Add driver / Add vehicle forms, with the person's own permissions.

// deno-lint-ignore no-explicit-any
type Json = any;

const text = (v: unknown, max = 120) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const day = (v: unknown) => { const s = text(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : ""; };
const digits = (v: unknown) => text(v, 40).replace(/\D/g, "");
const plateOf = (v: unknown) => text(v, 20).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^([A-Z]{3})(\d{3})([A-Z])$/, "$1 $2 $3");

const UNSURE = { type: "string", description: "Anything you could not read clearly or had to guess, in a few words. Empty if all clear." };

export const ACTION_TOOLS = [
  {
    name: "propose_new_driver",
    description: "Fill in the Add driver form for the person asking, from what they wrote and/or a photo they attached (national ID, driving license). Nothing is saved: the form appears in the chat, the person checks it and presses Save. Use it whenever someone asks you to register or add a new driver. Copy names and numbers exactly as written; leave a field empty when it is not given or not readable, never invent it. Only Fleet, IT and Administration can add drivers.",
    input_schema: {
      type: "object",
      properties: {
        full_name: { type: "string", description: "Full name as on the ID." },
        phone: { type: "string", description: "Phone number, e.g. 0788 123 456. Empty if not given." },
        phone_alt: { type: "string", description: "A second phone number, if given." },
        email: { type: "string" },
        gender: { type: "string", enum: ["female", "male", ""], description: "From the ID (Gore/F = female, Gabo/M = male) or what they wrote." },
        national_id: { type: "string", description: "The 16-digit national ID number, exactly as printed." },
        date_of_birth: { type: "string", description: "YYYY-MM-DD" },
        license_number: { type: "string", description: "Driving license number." },
        license_expiry: { type: "string", description: "Driving license expiry, YYYY-MM-DD." },
        photo_is: { type: "string", enum: ["national_id", "driving_license", "none"], description: "What the attached photo shows, if one is attached." },
        unsure: UNSURE,
      },
      required: ["full_name", "photo_is"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_new_car",
    description: "Fill in the Add vehicle form for the person asking, from what they wrote and/or a photo of the car's yellow card (carte jaune, the registration certificate). Nothing is saved: the form appears in the chat, the person checks it and presses Save. Use it whenever someone asks you to register or add a car. Copy the plate and chassis number exactly; leave a field empty when it is not given or not readable, never invent it. Only Fleet, IT and Administration can add cars.",
    input_schema: {
      type: "object",
      properties: {
        plate_number: { type: "string", description: "Plate, e.g. RAH 214 C." },
        make: { type: "string", description: "Brand, e.g. BYD, Geely, Toyota." },
        model: { type: "string", description: "Model, e.g. e2, EX2." },
        color: { type: "string" },
        year: { type: "integer", description: "Year of manufacture." },
        chassis_number: { type: "string", description: "Chassis / VIN number, exactly as printed." },
        owner_on_card: { type: "string", description: "The owner's name printed on the yellow card, if any." },
        photo_is: { type: "string", enum: ["yellow_card", "none"], description: "What the attached photo shows, if one is attached." },
        unsure: UNSURE,
      },
      required: ["plate_number", "photo_is"],
      additionalProperties: false,
    },
  },
];

export const ACTION_NAMES = new Set(ACTION_TOOLS.map((t) => t.name));

async function mayAdd(ctx: Ctx) {
  const [md, dept] = await Promise.all([ctx.db.rpc("is_managing_director"), ctx.db.rpc("current_department_slug")]);
  return md.data === true || ["fleet", "it"].includes(String(dept.data ?? ""));
}

export async function runAction(name: string, input: Json, ctx: Ctx): Promise<{ result: Json; card?: Json }> {
  if (!(await mayAdd(ctx))) {
    return { result: { error: "Only Fleet, IT and Administration can add drivers and cars. Tell the person so, and that Fleet can do it for them." } };
  }
  const unsure = text(input?.unsure, 200);

  if (name === "propose_new_driver") {
    const f = {
      full_name: text(input?.full_name, 80),
      phone: text(input?.phone, 30),
      phone_alt: text(input?.phone_alt, 30),
      email: text(input?.email, 80).toLowerCase(),
      gender: ["female", "male"].includes(input?.gender) ? input.gender : "",
      national_id: digits(input?.national_id).slice(0, 16),
      date_of_birth: day(input?.date_of_birth),
      license_number: text(input?.license_number, 40),
      license_expiry: day(input?.license_expiry),
    };
    if (!f.full_name) return { result: { error: "No name: ask for the driver's full name or a clear photo of their ID." } };
    // Possible duplicates: same phone (last 9 digits) or a very similar name.
    const dupes = new Map<string, string>();
    const tail = digits(f.phone).slice(-9);
    const longest = f.full_name.split(" ").sort((a, b) => b.length - a.length)[0] ?? "";
    const [byPhone, byName] = await Promise.all([
      tail.length === 9 ? ctx.db.from("drivers").select("id, full_name, phone, stage").or(`phone.ilike.%${tail}%,phone_alt.ilike.%${tail}%`).limit(5) : Promise.resolve({ data: [] }),
      longest.length >= 3 ? ctx.db.from("drivers").select("id, full_name, phone, stage").ilike("full_name", `%${longest.replace(/[%_,()]/g, "")}%`).limit(10) : Promise.resolve({ data: [] }),
    ]);
    const words = f.full_name.toLowerCase().split(" ");
    for (const d of (byPhone.data ?? []) as Json[]) dupes.set(d.id, `${d.full_name} (${d.phone}, same phone)`);
    for (const d of (byName.data ?? []) as Json[]) {
      const theirs = String(d.full_name).toLowerCase().split(/\s+/);
      if (words.filter((w) => w.length > 2 && theirs.includes(w)).length >= 2) dupes.set(d.id, `${d.full_name} (${d.phone}, ${d.stage})`);
    }
    const duplicates = [...dupes.values()].slice(0, 5);
    const photo = input?.photo_is === "national_id" ? "id" : input?.photo_is === "driving_license" ? "driving_license" : null;
    return {
      card: { kind: "driver", fields: f, photo, unsure, duplicates },
      result: {
        shown: true,
        duplicates,
        missing: [!f.phone && "phone"].filter(Boolean),
        next: "The form is now shown under your answer. In one or two lines: tell them to check it (above all the numbers) and press Save; say what is missing (a phone is required) or unclear; if there are possible duplicates, name them and ask them to make sure it is a new driver. They will be added as Applying, without a car.",
      },
    };
  }

  if (name === "propose_new_car") {
    const year = Number(input?.year);
    const f = {
      plate_number: plateOf(input?.plate_number),
      make: text(input?.make, 40),
      model: text(input?.model, 40),
      color: text(input?.color, 30),
      year: Number.isInteger(year) && year >= 1980 && year <= 2030 ? String(year) : "",
      chassis_number: text(input?.chassis_number, 30).toUpperCase().replace(/\s/g, ""),
      owner_on_card: text(input?.owner_on_card, 80),
    };
    if (!f.plate_number) return { result: { error: "No plate: ask for the plate number or a clear photo of the yellow card." } };
    const bare = f.plate_number.replace(/ /g, "");
    const num = bare.match(/\d{3}/)?.[0];
    const { data } = num ? await ctx.db.from("vehicles").select("id, plate_number, make, model").ilike("plate_number", `%${num}%`).limit(20) : { data: [] };
    const duplicates = ((data ?? []) as Json[]).filter((v) => String(v.plate_number).toUpperCase().replace(/[^A-Z0-9]/g, "") === bare).map((v) => `${v.plate_number} (${[v.make, v.model].filter(Boolean).join(" ") || "already in Fleet"})`);
    return {
      card: { kind: "car", fields: f, photo: input?.photo_is === "yellow_card" ? "vehicle_yellow_card" : null, unsure, duplicates },
      result: {
        shown: true,
        duplicates,
        next: duplicates.length
          ? "This plate is already in Fleet. Say so in one line and that they should open the car instead of adding it again. The form is shown but its Save will refuse."
          : "The form is now shown under your answer. In one or two lines: tell them to check it (above all the plate and chassis number) and press Save, and say anything unclear. The owner, the driver and the handover dates are set later on the car's page in Fleet.",
      },
    };
  }

  return { result: { error: `Unknown action ${name}.` } };
}

// What goes in the question log: which form, never the personal details.
export const logInput = (name: string, input: Json) => ({ name, input: { fields: Object.keys(input ?? {}).filter((k) => input[k] !== "" && input[k] != null) } });
