// "Tomorrow 7:30", "an hour from now", "ejo saa moya", "24 Dec 14:00" -> a
// moment, in Kigali time (UTC+2, no summer time). Rides can be booked 10
// minutes to 14 days ahead, as on the Dispatch page. A real driver comes at
// this time, so when it can be read two ways the rider is asked, never guessed.

import type { Lang } from "./lang.ts";

const KIGALI = 2 * 3600_000;
const MIN = 60_000, DAY = 86_400_000;
export const SOONEST = 10 * MIN, LATEST = 14 * DAY;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = (n: number) => String(n).padStart(2, "0");

export type When = { at: string } | { choose: string[] } | { problem: "no_time" | "too_soon" | "too_far" | "past" } | null; // null: not a time at all

export function fitsWindow(iso: string, now: Date): { at: string } | { problem: "too_soon" | "too_far" | "past" } {
  const ms = Date.parse(iso) - now.getTime();
  return ms < -MIN ? { problem: "past" } : ms < SOONEST ? { problem: "too_soon" } : ms > LATEST ? { problem: "too_far" } : { at: new Date(iso).toISOString() };
}

// Words -> digits, so typed, spoken and French or Kinyarwanda times read the same.
const EN: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const FR: Record<string, number> = { une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, trente: 30 };
const DAY_WORDS: [RegExp, string][] = [
  [/\blundi\b|\b(?:ku)?wa mbere\b/g, "mon"], [/\bmardi\b|\b(?:ku)?wa kabiri\b/g, "tue"], [/\bmercredi\b|\b(?:ku)?wa gatatu\b/g, "wed"], [/\bjeudi\b|\b(?:ku)?wa kane\b/g, "thu"],
  [/\bvendredi\b|\b(?:ku)?wa gatanu\b/g, "fri"], [/\bsamedi\b|\b(?:ku)?wa gatandatu\b/g, "sat"], [/\bdimanche\b|\bcyumweru\b/g, "sun"],
];
// Kinyarwanda counts from 7:00: saa moya = 7, saa sita = 12, saa kumi n'ebyiri = 6.
const SAA: [RegExp, number][] = [
  [/kumi n'?\s?(?:imwe|rimwe)/, 5], [/kumi n'?\s?(?:ebyiri|abiri|ebyeri)/, 6], [/kumi/, 4], [/moya|mbere/, 7], [/m?biri|mbili|ebyiri/, 8], [/tatu|eshatu/, 9], [/[iy]?ine|enye|kane/, 10],
  [/tanu|eshanu/, 11], [/sita|esheshatu/, 12], [/saba|ndwi/, 1], [/(?:umu)?nani|munani/, 2], [/[ic]cy?enda|cyenda/, 3],
];
function plain(input: string): string {
  let t = ` ${input.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019`]/g, "'").replace(/\s+/g, " ").trim()} `;
  for (const [re, d] of DAY_WORDS) t = t.replace(re, d);
  t = t.replace(/\b(a|p)\.\s?m\b\.?/g, "$1m");
  t = t.replace(/\b(twenty|thirty|forty|fifty)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g, (_, a, b) => String(EN[a] + EN[b]));
  t = t.replace(/\b[a-z]+\b/g, (w) => String(EN[w] ?? FR[w] ?? w));
  // "half past 7", "quarter to 8", "7 heures et demie", "7 thirty"
  t = t.replace(/\bhalf past (\d{1,2})\b/g, "$1:30").replace(/\b(?:a )?quarter past (\d{1,2})\b/g, "$1:15").replace(/\b(?:a )?quarter to (\d{1,2})\b/g, (_, h) => `${(Number(h) + 23) % 24 || 12}:45`);
  t = t.replace(/\b(\d{1,2}) ?(?:h|heures?) et demie\b/g, "$1:30").replace(/\b(\d{1,2}) heures? (\d{2})\b/g, "$1:$2").replace(/\b(\d{1,2}) (15|20|30|40|45|50)\b(?! ?(?:min|hour|hr|day|heure))/g, "$1:$2");
  return t;
}

const MORNING = /\b(morning|matin|mugitondo|gitondo|mu gitondo)\b/, LATER_HALF = /\b(evening|afternoon|soir|apres-midi|umugoroba|nimugoroba|z?'?umugoroba|manywa|z?'?amanywa|gicamunsi|igicamunsi|tonight|night|nijoro|ijoro)\b/;
const NIGHT = /\b(tonight|night|nijoro|ijoro|soir)\b/;

export function parseWhen(input: string, now: Date): When {
  let t = plain(input);
  const local = new Date(now.getTime() + KIGALI); // read with getUTC*
  let y = local.getUTCFullYear(), mo = local.getUTCMonth(), da = local.getUTCDate();
  let day: "none" | "today" | "other" = "none", weekday = false;

  // "In 2 hours", "an hour from now", "1h30 from now", "mu minota 30", or just "30 minutes".
  const N = "(\\d{1,3}(?:\\.5)?|an?|half an)";
  const H = `(?:${N} ?(?:hours?|hrs?|heures?|h)\\b|(?:isaha|masaha)(?: (imwe|abiri|atatu|ane|atanu|\\d{1,2}))?)`;
  const span = new RegExp(`^ (?:(?:in|after|dans|mu|nyuma y'|about|like|at) ?)*(?:(\\d{1,2}) ?h ?(\\d{2})\\b|${H}(?: ?(?:and|et|n'))? ?(?:(a half|demie|igice)|(\\d{1,3}) ?(?:minutes?|mins?)?\\b)?|(?:minota |iminota )?(\\d{1,3}) ?(?:minutes?|mins?|m)?\\b)`);
  const starts = /\b(in|after|dans|mu|nyuma y'?) ?(?=(?:about )?(?:\d|an? |half an |isaha|masaha|minota|iminota))/.exec(t);
  const fromNow = /\b(from now|time)\b/.test(t);
  const only = new RegExp(`^ (?:\\d{1,3}(?:\\.5)?|an?|half an) ?(?:hours?|hrs?|minutes?|mins?|heures?)(?: and a half| \\d{1,2} ?(?:minutes?|mins?))? $`).test(t);
  const inDays = /\b(?:in|after|dans) (\d{1,2}|a) (?:days?|jours?)\b/.exec(t);
  if (inDays) { da += inDays[1] === "a" ? 1 : Number(inDays[1]); day = "other"; t = t.replace(inDays[0], " "); }
  else if (/\b(?:in|dans) (?:a|1) week\b/.test(t)) { da += 7; day = "other"; t = t.replace(/\b(?:in|dans) (?:a|1) week\b/, " "); }
  else if (starts || fromNow || only) {
    let part = starts ? ` ${t.slice(starts.index).trim()} ` : t;
    if (!starts && fromNow) { const x = /(\d{1,3}(?:\.5)?|an?|half an) ?(?:hours?|hrs?|h|minutes?|mins?)\b/.exec(t); if (x) part = ` ${t.slice(x.index).trim()} `; }
    const m = span.exec(part);
    if (m && (m[0].match(/\d|isaha|masaha|\ban?\b/))) {
      const word: Record<string, number> = { imwe: 1, abiri: 2, atatu: 3, ane: 4, atanu: 5 };
      let mins = -1;
      if (m[1]) mins = Number(m[1]) * 60 + Number(m[2]);
      else if (m[7]) { if (/minota|\dm|min|m /.test(m[0])) mins = Number(m[7]); }
      else { const h = m[3] ? (m[3] === "half an" ? 0.5 : /^an?$/.test(m[3]) ? 1 : Number(m[3])) : m[4] ? word[m[4]] ?? Number(m[4]) : 1; mins = h * 60 + (m[5] ? 30 : m[6] ? Number(m[6]) : 0); }
      if (mins >= 0) return fitsWindow(new Date(now.getTime() + mins * MIN).toISOString(), now);
    }
  }

  // The day.
  const wd = /\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday|s|rs|r)?\b/.exec(t);
  const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:,? 20\d\d\b)?/.exec(t);
  const md = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?::|h|am|pm))(?:,? 20\d\d\b)?/.exec(t);
  const num = /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/.exec(t);
  if (day === "other") { /* in 3 days */ }
  else if (/\b(?:day )?after (?:tomorrow|tmrw|tmr)\b|\bapres[- ]demain\b|\bejo ?bundi\b/.test(t)) { da += 2; day = "other"; }
  else if (/\b(tomorrow|tomorow|tommorow|tommorrow|tmrw|tmr|demain|ejo)\b/.test(t)) { da += 1; day = "other"; }
  else if (/\b(today|tonight|this (?:morning|afternoon|evening)|uyu munsi|uyumunsi|none|aujourd'hui|ce soir|nimugoroba|nijoro)\b/.test(t)) day = "today";
  else if (dm || md || num) {
    const dd = Number(dm ? dm[1] : md ? md[2] : num![1]);
    const mm = dm ? MONTHS.indexOf(dm[2]) : md ? MONTHS.indexOf(md[1]) : Number(num![2]) - 1;
    if (mm < 0 || mm > 11 || dd < 1 || dd > 31) return null;
    if (Date.UTC(y, mm, dd) < Date.UTC(y, mo, da)) y += 1;
    if (new Date(Date.UTC(y, mm, dd)).getUTCMonth() !== mm) return null; // 31 February
    mo = mm; da = dd; day = "other";
    t = t.replace((dm ?? md ?? num)![0], " ");
  } else if (wd) {
    let ahead = (DAYS.indexOf(wd[1]) - local.getUTCDay() + 7) % 7;
    if (ahead === 0 && /\b(next|prochain|gutaha)\b/.test(t)) ahead = 7;
    da += ahead; day = ahead === 0 ? "today" : "other"; weekday = true;
  }

  // The time: h, m and whether morning or evening is certain.
  let h = -1, m = 0, sure = false;
  const morning = MORNING.test(t), later = LATER_HALF.test(t), night = NIGHT.test(t);
  const saa = /\bsaa\b/.test(t) ? t.slice(t.search(/\bsaa\b/) + 3) : "";
  const kin = saa ? SAA.map(([re, n]) => ({ at: saa.search(re), n })).filter((x) => x.at >= 0 && x.at < 4).sort((a, b) => a.at - b.at)[0] : undefined;
  const c = /\b(\d{1,2})\s*(?::|h|\.)\s*(\d{2})\s*(am|pm)?\b/.exec(t);
  const o = /\b(\d{1,2})\s*(am|pm|h\b|heures?\b|o'?clock)/.exec(t);
  const four = day !== "none" || /^ (?:at )?\d{3,4} $/.test(t) ? /\b([01]?\d|2[0-3])([0-5]\d)\b/.exec(t) : null;
  const b = /\b(?:at|a|around|by)\s+(\d{1,2})\b/.exec(t) ?? (day !== "none" ? /\b(\d{1,2})\b/.exec(t) : /^\s*(\d{1,2})\s*$/.exec(t));
  let mark = "", bare = false;
  if (kin) {
    h = kin.n; m = /igice/.test(saa) ? 30 : Number(/iminota (\d{1,2})/.exec(saa)?.[1] ?? 0);
    if (h === 12) { h = /ijoro/.test(t) ? 24 : 12; }
    else if (h <= 4 ? !/ijoro|gitondo/.test(t) : h <= 6 ? !morning : later) h += 12; // saa munani = 14:00, saa kumi n'imwe = 17:00
    sure = morning || later || h >= 12 && h < 17;
  } else if (/\bsaa ?\d/.test(t) && !c?.[3] && Number(/\bsaa ?(\d{1,2})/.exec(t)![1]) <= 12) return { problem: "no_time" }; // "saa 2" can be 2:00 or 8:00
  else if (c) { h = Number(c[1]); m = Number(c[2]); mark = c[3] ?? ""; sure = /^0/.test(c[1]); }
  else if (o) { h = Number(o[1]); mark = /^[ap]m$/.test(o[2]) ? o[2] : ""; sure = /^h/.test(o[2]); }
  else if (four) { h = Number(four[1]); m = Number(four[2]); sure = four[0].length === 4; }
  else if (/\b(noon|midday|midi)\b/.test(t)) { h = 12; sure = true; }
  else if (/\b(midnight|minuit)\b/.test(t)) { h = 24; sure = true; if (day === "none") day = "today"; }
  else if (b) { h = Number(b[1]); bare = !/^0/.test(b[1]); sure = !bare; }
  if (h < 0) return day === "none" ? null : { problem: "no_time" };
  if (h > 24 || (h === 24 && m > 0 && !kin) || m > 59) return null;
  if (mark === "pm" && h < 12) h += 12;
  if (mark === "am" && h === 12) h = 0;
  if (mark || h > 12 || h === 0) sure = true;
  if (!sure && !kin) {
    if (morning) sure = true;
    else if (later) { h = h === 12 ? (night ? 24 : 12) : night && h <= 4 ? h + 24 : h + 12; sure = true; } // "tonight at 1" is after midnight
  }
  const at = (hh: number, plus = 0) => Date.UTC(y, mo, da + plus, hh, m) - KIGALI;
  const iso = (ms: number) => new Date(ms).toISOString();
  const ok = (ms: number) => ms >= now.getTime() + SOONEST;
  if (day === "none" || (day === "today" && weekday)) {
    // Only a time: the next time the clock shows it; both, if 9 could be tonight or the morning.
    const step = weekday ? 7 : 1;
    const early = ok(at(h)) ? at(h) : at(h, step);
    if (!sure && h < 12 && !ok(at(h)) && ok(at(h + 12))) return weekday ? fitsWindow(iso(at(h + 12)), now) : { choose: [iso(at(h + 12)), iso(early)] };
    if (bare && !sure && !weekday && h <= 6 && !ok(at(h)) && h > 0) return { choose: [iso(early), iso(early + 12 * 60 * MIN)] };
    return fitsWindow(iso(early), now);
  }
  // "Today 9" said in the evening is 21:00.
  if (day === "today" && !sure && h < 12 && !ok(at(h)) && ok(at(h + 12))) return fitsWindow(iso(at(h + 12)), now);
  // "Tomorrow at 5": morning or evening? 7 to 11 is read as the morning.
  if (day === "other" && bare && !sure && h >= 1 && h <= 6) { const both = [at(h), at(h + 12)].map(iso).filter((x) => "at" in fitsWindow(x, now)); if (both.length === 2) return { choose: both }; }
  return fitsWindow(iso(at(h)), now);
}

// "today at 18:00", "tomorrow (Thu 24 Dec) at 07:30", "Fri 25 Dec at 06:00"
export function sayWhen(iso: string, now: Date, lang: Lang = "en"): string {
  const { days, date, time } = parts(iso, now, lang);
  if (lang === "rw") return `${days === 0 ? "uyu munsi" : days === 1 ? `ejo (${date})` : date}, ${time}`;
  if (lang === "fr") return `${days === 0 ? "aujourd'hui" : days === 1 ? `demain (${date})` : date} à ${time}`;
  return `${days === 0 ? "today" : days === 1 ? `tomorrow (${date})` : date} at ${time}`;
}
const RW_DAYS = ["ku cyumweru", "ku wa mbere", "ku wa kabiri", "ku wa gatatu", "ku wa kane", "ku wa gatanu", "ku wa gatandatu"];
const RW_MONTHS = ["Mutarama", "Gashyantare", "Werurwe", "Mata", "Gicurasi", "Kamena", "Nyakanga", "Kanama", "Nzeri", "Ukwakira", "Ugushyingo", "Ukuboza"];
const FR_DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const FR_MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
function parts(iso: string, now: Date, lang: Lang = "en") {
  const a = new Date(Date.parse(iso) + KIGALI), n = new Date(now.getTime() + KIGALI);
  const days = Math.round((Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate()) - Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())) / DAY);
  const mon = MONTHS[a.getUTCMonth()];
  const d = a.getUTCDate(), wd = a.getUTCDay(), m = a.getUTCMonth(), time = `${two(a.getUTCHours())}:${two(a.getUTCMinutes())}`;
  const brief = `${two(d)}/${two(m + 1)}`;
  if (lang === "rw") return { days, name: RW_DAYS[wd], brief, date: `${RW_DAYS[wd]}, ${d} ${RW_MONTHS[m]}`, time };
  if (lang === "fr") return { days, name: FR_DAYS[wd], brief, date: `${FR_DAYS[wd]} ${d} ${FR_MONTHS[m]}`, time };
  return { days, name: DAY_NAMES[a.getUTCDay()], brief, date: `${DAY_NAMES[a.getUTCDay()]} ${a.getUTCDate()} ${mon[0].toUpperCase()}${mon.slice(1)}`, time: `${two(a.getUTCHours())}:${two(a.getUTCMinutes())}` };
}

export const clockNow = (now: Date, lang: Lang = "en") => { const p = parts(now.toISOString(), now, lang); return `${p.date}, ${p.time}`; };
/** For a button: "Today 21:45", "Tomorrow 07:00", "Sun 27 Dec 06:00" (20 letters at most). */
export function shortWhen(iso: string, now: Date, lang: Lang = "en"): string {
  const p = parts(iso, now, lang);
  if (lang === "rw") return `${p.days === 0 ? "Uyu munsi" : p.days === 1 ? "Ejo" : p.brief} ${p.time}`;
  if (lang === "fr") return `${p.days === 0 ? "Aujourd'hui" : p.days === 1 ? "Demain" : p.brief} ${p.time}`;
  return `${p.days === 0 ? "Today" : p.days === 1 ? "Tomorrow" : p.date} ${p.time}`;
}
/** Times that really can be booked now: about an hour from now, then the next two mornings-to-work hours. */
export function suggestTimes(now: Date): string[] {
  const q = 15 * MIN, soon = Math.ceil((now.getTime() + 60 * MIN) / q) * q;
  const l = new Date(now.getTime() + KIGALI);
  const morning = (h: number) => Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() + 1, h) - KIGALI;
  return [soon, morning(7), morning(8)].map((x) => new Date(x).toISOString());
}
/** Three things to type that are true today: never a time that has passed. */
export function typeExamples(now: Date, lang: Lang = "en"): string {
  const d = new Date(now.getTime() + KIGALI + 2 * DAY).getUTCDay();
  if (lang === "rw") return `*mu masaha 2*, *ejo 7:30* cyangwa *${RW_DAYS[d]} 6:00*`;
  if (lang === "fr") return `*dans 2 heures*, *demain 7h30* ou *${FR_DAYS[d]} 6h*`;
  return `*in 2 hours*, *tomorrow 7:30* or *${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d]} 6am*`;
}
