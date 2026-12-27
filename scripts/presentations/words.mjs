// Lists every line of a presentation, to translate it: node scripts/presentations/words.mjs drive
import { existsSync } from 'node:fs';
import { DECKS as C } from './decks-3.mjs';
const T = existsSync('scripts/presentations/decks-4.mjs') ? (await import('./decks-4.mjs')).DECKS : [];
export const nodes = (html) => [...html.replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/>([^<]+)</g)].map((m) => m[1].trim()).filter((t) => /\p{L}{2}/u.test(t));
const ids = process.argv.slice(2), seen = new Set();
if (ids.length) for (const d of [...C, ...T].filter((x) => ids.includes(x.id))) { console.log('##', d.id); for (const s of d.slides) for (const t of [...nodes(s.html), s.name, '~' + s.say]) if (!seen.has(t)) { seen.add(t); console.log(t); } }
