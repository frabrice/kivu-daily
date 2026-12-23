// "Tomorrow 7:30", "Friday 6am", "in 2 hours", "24 Dec 14:00" -> a moment, in
// Kigali time (UTC+2, no summer time). Rides can be booked 10 minutes to 14
// days ahead, as on the Dispatch page.

const KIGALI = 2 * 3600_000;
const MIN = 60_000, DAY = 86_400_000;
export const SOONEST = 10 * MIN, LATEST = 14 * DAY;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = (n: number) => String(n).padStart(2, "0");

export type When = { at: string } | { problem: "no_time" | "too_soon" | "too_far" } | null; // null: not a time at all

export function fitsWindow(iso: string, now: Date): When {
  const ms = Date.parse(iso) - now.getTime();
  return ms < SOONEST ? { problem: "too_soon" } : ms > LATEST ? { problem: "too_far" } : { at: new Date(iso).toISOString() };
}

export function parseWhen(input: string, now: Date): When {
  let t = ` ${input.toLowerCase().replace(/\s+/g, " ").trim()} `;
  const rel = /\b(?:in|after|dans|mu)\s+(an?|half an|\d{1,3}(?:\.5)?)\s*(hours?|hrs?|h|heures?|minutes?|mins?|m|days?)\b/.exec(t);
  if (rel) {
    const n = rel[1] === "half an" ? 0.5 : /^an?$/.test(rel[1]) ? 1 : Number(rel[1]);
    const unit = /^d/.test(rel[2]) ? DAY : /^h/.test(rel[2]) ? 60 * MIN : MIN;
    return fitsWindow(new Date(now.getTime() + n * unit).toISOString(), now);
  }
  // The day.
  const local = new Date(now.getTime() + KIGALI); // read with getUTC*
  let y = local.getUTCFullYear(), mo = local.getUTCMonth(), da = local.getUTCDate();
  let day: "none" | "today" | "other" = "none";
  const wd = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday|s|rs|r)?\b/.exec(t);
  const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(t) ?? null;
  const md = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?::|h|am|pm))/.exec(t);
  const num = /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/.exec(t);
  if (/\b(day after tomorrow|apres[- ]demain|après[- ]demain|ejobundi)\b/.test(t)) { da += 2; day = "other"; }
  else if (/\b(tomorrow|tmrw|tmr|tomorow|demain|ejo)\b/.test(t)) { da += 1; day = "other"; }
  else if (/\b(today|tonight|this (?:morning|afternoon|evening)|uyu munsi|none|aujourd'hui|ce soir)\b/.test(t)) day = "today";
  else if (dm || md || num) {
    const dd = Number(dm ? dm[1] : md ? md[2] : num![1]);
    const mm = dm ? MONTHS.indexOf(dm[2]) : md ? MONTHS.indexOf(md[1]) : Number(num![2]) - 1;
    if (mm < 0 || mm > 11 || dd < 1 || dd > 31) return null;
    if (Date.UTC(y, mm, dd) < Date.UTC(y, mo, da)) y += 1;
    mo = mm; da = dd; day = "other";
    t = t.replace((dm ?? md ?? num)![0], " ");
  } else if (wd) {
    const ahead = (DAYS.indexOf(wd[1]) - local.getUTCDay() + 7) % 7;
    da += ahead; day = ahead === 0 ? "none" : "other";
    if (ahead === 0) day = "today";
  }
  // The time.
  let h = -1, m = 0;
  const half = /\b(am|pm|a\.m\.?|p\.m\.?)/;
  const c = /\b(\d{1,2})\s*(?::|h|\.)\s*(\d{2})\s*(am|pm|a\.m|p\.m)?/.exec(t);
  const o = /\b(\d{1,2})\s*(am|pm|a\.m|p\.m|h\b|heures?\b|o'?clock)/.exec(t);
  const b = /\b(?:at|à|a|saa)\s+(\d{1,2})\b/.exec(t) ?? (day !== "none" ? /\b(\d{1,2})\b/.exec(t) : /^\s*(\d{1,2})\s*$/.exec(t));
  let mark = "";
  if (c) { h = Number(c[1]); m = Number(c[2]); mark = c[3] ?? ""; }
  else if (o) { h = Number(o[1]); mark = half.test(o[2]) ? o[2] : ""; }
  else if (/\b(noon|midday|midi)\b/.test(t)) h = 12;
  else if (/\bmidnight\b/.test(t)) return day === "none" && !/tonight/.test(t) ? { problem: "no_time" } : fitsWindow(new Date(Date.UTC(y, mo, da + 1) - KIGALI).toISOString(), now);
  else if (b) h = Number(b[1]);
  if (h < 0) return day === "none" && !wd ? null : { problem: "no_time" };
  if (h > 23 || m > 59) return null;
  if (/^p/.test(mark) && h < 12) h += 12;
  if (/^a/.test(mark) && h === 12) h = 0;
  if (!mark && h < 12 && h > 0 && (/\b(evening|afternoon|soir|nimugoroba|tonight|night)\b/.test(t))) h += 12;
  let at = Date.UTC(y, mo, da, h, m) - KIGALI;
  // Only a time, already gone today: they mean tomorrow. The confirm screen shows the day.
  if (day === "none" && at < now.getTime() + SOONEST) at += DAY;
  else if (wd && day === "today" && at < now.getTime() + SOONEST) at += 7 * DAY;
  return fitsWindow(new Date(at).toISOString(), now);
}

// "today at 18:00", "tomorrow (Thu 24 Dec) at 07:30", "Fri 25 Dec at 06:00"
export function sayWhen(iso: string, now: Date): string {
  const a = new Date(Date.parse(iso) + KIGALI), n = new Date(now.getTime() + KIGALI);
  const days = Math.round((Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate()) - Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())) / DAY);
  const mon = MONTHS[a.getUTCMonth()];
  const date = `${DAY_NAMES[a.getUTCDay()]} ${a.getUTCDate()} ${mon[0].toUpperCase()}${mon.slice(1)}`;
  const time = `${two(a.getUTCHours())}:${two(a.getUTCMinutes())}`;
  return `${days === 0 ? "today" : days === 1 ? `tomorrow (${date})` : date} at ${time}`;
}
