// Driver success, the part that needs no server: how a driver's step reads,
// and the Monday message each driver gets.

export type Step = 'pay' | 'online' | 'yes' | 'finish' | 'earn';
export interface StepFacts { online: number; offered: number; accepted: number; lost: number; trips: number; fares: number; low_days: number; days: number }
export const STEP_TAG: Record<Step, string> = { pay: 'Kept off: payment', online: 'Not online enough', yes: 'Does not say yes', finish: 'Does not finish', earn: 'Earns too little' };

const n1 = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const hours = (min: number) => (min < 60 ? n1(Math.round(min), 'minute') : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`);

/** One sentence: what the numbers say about the step that fails. */
export function stepText(step: Step, f: StepFacts): string {
  if (step === 'pay') return 'Placide follows the payment first.';
  if (step === 'online') return `${f.online ? `Online ${hours(f.online)}` : 'Not online at all'} yesterday.${f.low_days > 1 ? ` Under 8 hours on ${f.low_days} of the last ${f.days} days.` : ''}`;
  if (step === 'yes') return `${n1(f.offered, 'trip')} offered in 3 days, ${f.accepted} taken.`;
  if (step === 'finish') return `${n1(f.lost, 'trip')} cancelled after a yes this week, ${f.trips} finished.`;
  return `${Math.round(f.fares).toLocaleString('en-US')} RWF from the app in the last ${f.days} days.`;
}
/** What to ask first. */
export const STEP_ASK: Record<Exclude<Step, 'pay'>, string> = {
  online: 'Ask what stops them: the phone, the app, money, or no wish to work with us?',
  yes: 'Is the sound on? Where do they wait? Do they know how an offer works?',
  finish: 'Listen to the driver, and compare it with what the client said.',
  earn: 'Agree a plan: which hours, which place, how many trips a day.',
};
/** Placide's and Baptiste's reasons go to them; for the others Joella agrees a plan. */
export const SENDS_TO: Record<string, string> = { phone: 'Baptiste', payment: 'Placide', garage: 'Placide', sick: 'Placide', day_off: 'Placide', accident: 'Placide', left: 'Placide' };

export interface WeekRow { id: string; name: string; phone: string | null; kept_off: boolean; days: number; online: number; low: number; trips: number; offered: number; accepted: number; lost: number; fares: number; target: number | null; before: number; before_days: number; sent_at: string | null; body: string | null }

/** The best driver, and the one who earned more than the week before. Nobody is named without a trip. */
export function stars(rows: WeekRow[]): { best: string | null; better: string | null } {
  const best = [...rows].filter((r) => r.trips > 0).sort((a, b) => b.fares - a.fares || b.trips - a.trips)[0] ?? null;
  const better = [...rows].filter((r) => r.id !== best?.id && r.trips > 0 && r.before_days >= 4 && r.fares > r.before).sort((a, b) => b.fares - b.before - (a.fares - a.before))[0] ?? null;
  return { best: best?.id ?? null, better: better?.id ?? null };
}
/** The one thing to do better: the first step that fails over the week. */
export function weekStep(r: WeekRow): Exclude<Step, 'pay'> | null {
  if (r.days > 0 && r.low * 2 > r.days) return 'online';
  if (r.offered >= 8 && r.accepted * 10 < r.offered) return 'yes';
  if (r.lost >= 2) return 'finish';
  return r.target && r.fares < r.target ? 'earn' : null;
}
export type Lang = 'rw' | 'fr' | 'en';
const money = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
// Whole names read badly in a greeting: the last word that is not in capitals, else the last one.
export function callName(full: string): string {
  const w = full.trim().split(/\s+/);
  return w.filter((x) => x !== x.toUpperCase()).pop() ?? w[w.length - 1] ?? '';
}
export function weekMessage(r: WeekRow, busy: number[], star: 'best' | 'better' | null, bestName: string | null, lang: Lang): string {
  const h = Math.round(r.online / 60), at = busy.map((x) => `${String(x).padStart(2, '0')}:00`), step = weekStep(r), nm = callName(r.name);
  const T = {
    rw: {
      hi: `Muraho ${nm}, dore icyumweru cyawe muri Kivu Ride:`, online: `Amasaha wamaze kuri murandasi (online): ${h}`, trips: `Ingendo warangije: ${r.trips}`, fares: `Amafaranga yavuye muri app: ${money(r.fares)}`,
      best: 'Ni wowe wakoze neza kurusha abandi muri iki cyumweru. Turagushimiye!', better: 'Wateye imbere cyane ugereranyije n’icyumweru gishize. Komereza aho!', other: `Uwakoze neza kurusha abandi: ${bestName}.`,
      online_: 'Iki cyumweru: gerageza kuba online nibura amasaha 8 ku munsi.', yes: 'Iki cyumweru: emera ingendo vuba. Reba ko telefone ifite ijwi.', finish: 'Iki cyumweru: rangiza urugendo wemeye. Nihagira ikibazo, hamagara 6023.', earn: 'Iki cyumweru: gerageza kugeza ku 22,500 RWF ku munsi avuye muri app.',
      busy: `Abakiriya basaba cyane saa: ${at.join(', ')}.`, end: 'Ufite ikibazo? Hamagara 6023. Kivu Ride',
    },
    fr: {
      hi: `Bonjour ${nm}, voici votre semaine chez Kivu Ride :`, online: `Heures en ligne : ${h}`, trips: `Courses terminées : ${r.trips}`, fares: `Argent gagné dans l’application : ${money(r.fares)}`,
      best: 'Vous êtes le meilleur chauffeur de la semaine. Merci !', better: 'Vous avez beaucoup progressé depuis la semaine passée. Continuez !', other: `Meilleur chauffeur de la semaine : ${bestName}.`,
      online_: 'Cette semaine : essayez d’être en ligne au moins 8 heures par jour.', yes: 'Cette semaine : acceptez vite les courses. Vérifiez que le son du téléphone est activé.', finish: 'Cette semaine : terminez chaque course acceptée. En cas de problème, appelez le 6023.', earn: 'Cette semaine : visez 22,500 RWF par jour dans l’application.',
      busy: `Les clients demandent le plus vers : ${at.join(', ')}.`, end: 'Une question ? Appelez le 6023. Kivu Ride',
    },
    en: {
      hi: `Hello ${nm}, here is your week with Kivu Ride:`, online: `Hours online: ${h}`, trips: `Trips finished: ${r.trips}`, fares: `Money from the app: ${money(r.fares)}`,
      best: 'You are the best driver of the week. Thank you!', better: 'You improved a lot since last week. Keep going!', other: `Best driver of the week: ${bestName}.`,
      online_: 'This week: try to be online at least 8 hours a day.', yes: 'This week: say yes to trips quickly. Check that the sound of the phone is on.', finish: 'This week: finish each trip you said yes to. With a problem, call 6023.', earn: 'This week: aim for 22,500 RWF a day from the app.',
      busy: `Clients ask most around: ${at.join(', ')}.`, end: 'A question? Call 6023. Kivu Ride',
    },
  }[lang];
  return [T.hi, '', T.online, T.trips, T.fares, '', star ? T[star] : bestName ? T.other : null, step ? T[step === 'online' ? 'online_' : step] : null, at.length ? T.busy : null, '', T.end]
    .filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n');
}
