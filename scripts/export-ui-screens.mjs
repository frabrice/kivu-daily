// Export the Kivu Ride design canvas into public/ui-screens/ for IT & Product → App UIs.
//
//   node scripts/export-ui-screens.mjs <folder holding canvas.json and the *.dc.html files>
//
// Each artboard becomes a standalone page that public/ui-screens/player.js runs.
// Images must already be in public/ui-screens/img/<blob id>.jpg (the canvas's /_blob/<id>).
// Sections follow the canvas's numbered title rows; sticky notes in a row become its notes.
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src || !fs.existsSync(path.join(src, 'canvas.json'))) {
  console.error('Usage: node scripts/export-ui-screens.mjs <folder with canvas.json>');
  process.exit(1);
}
const out = path.resolve('public/ui-screens');
const canvas = JSON.parse(fs.readFileSync(path.join(src, 'canvas.json'), 'utf8'));
// Unique per export, so browsers fetch fresh screens and player after every update.
const VERSION = new Date().toISOString().slice(0, 16) + 'Z';
const PHONE_W = 390;
const PHONE_H = 844;

// Section names, keyed by the canvas's title number. Anything new falls back to the title text.
const SECTIONS = {
  1: { id: 'ride', title: 'Kivu Ride', subtitle: 'The home screen first, then a ride in 3 taps', app: 'Rider app' },
  2: { id: 'explore', title: 'Kivu Explore', subtitle: 'Landing: the only screens with the bottom menu', app: 'Rider app' },
  3: { id: 'listings', title: 'Listings', subtitle: 'The story first, no bottom menu', app: 'Rider app' },
  4: { id: 'booking', title: 'Booking', subtitle: 'The visit and the ride, one payment', app: 'Rider app' },
  5: { id: 'after', title: 'After booking', subtitle: 'Never left wondering', app: 'Rider app' },
  6: { id: 'creator', title: 'Plan a day & creators', subtitle: 'One driver all day · Become a creator', app: 'Rider app' },
  16: { id: 'rider-trip', title: 'On the trip', subtitle: 'Trip code, waiting, extras and paying at the end', app: 'Rider app' },
  17: { id: 'signup', title: 'Opening an account', subtitle: 'Kivu Prestige and Kivu Kids sign-up', app: 'Rider app' },
  11: { id: 'prestige', title: 'Kivu Prestige', subtitle: 'Open the account, then one balance for many riders', app: 'Rider app' },
  15: { id: 'guest', title: 'Prestige: ride for a guest', subtitle: 'The guest needs no app', app: 'Rider app' },
  12: { id: 'kids', title: 'Kivu Kids', subtitle: 'Open the account, then rides for children', app: 'Rider app' },
  18: { id: 'kids-schedule', title: 'Kivu Kids schedule', subtitle: 'The week, repeating rides and one-off bookings', app: 'Rider app' },
  13: { id: 'school', title: 'School view', subtitle: 'See only, no work', app: 'Rider app' },
  14: { id: 'driver-app', title: 'Driver app', subtitle: 'Every state, from going online to the wallet', app: 'Driver app' },
  8: { id: 'driver-pay', title: 'Daily car payment', subtitle: 'Pay any way, in one tap', app: 'Driver app' },
  10: { id: 'owner-view', title: 'Owner view', subtitle: 'Cars, money, analytics and alerts in the Kivu Ride app', app: 'Owners' },
  7: { id: 'owner-wallet', title: 'Owner wallet', subtitle: 'Powered by Bank of Kigali', app: 'Owners' },
  9: { id: 'owner-web', title: 'Owners on the web', subtitle: 'The same view in a browser', app: 'Owners' },
  19: { id: 'first-run', title: 'First run', subtitle: 'One splash, then sign in with your phone', app: 'Rider app' },
  20: { id: 'driver-signup', title: 'Driver sign-up', subtitle: 'Phone code first, then the fleet code', app: 'Driver app' },
};
const APP_ORDER = ['Rider app', 'Driver app', 'Owners'];
// Account journeys start with opening the account: the sign-up screens lead their flow,
// whatever row they sit in on the canvas. `after` would place screens next to another one.
const MOVES = [
  { to: 'prestige', notesFrom: 'signup', start: ['PrestigeCreate', 'PrestigeSetupName', 'PrestigeTerms', 'PrestigeSetupTopUp', 'PrestigeReady'] },
  { to: 'kids', notesFrom: 'signup', start: ['KidsWelcome', 'KidsSetupChild', 'KidsSetupPlaces', 'KidsTerms', 'KidsReady', 'KidsHomeNew'] },
];
// Flow order in the list, by canvas title number; rows not listed go last.
const RANK = [19, 1, 16, 2, 3, 4, 5, 6, 17, 11, 15, 12, 18, 13, 20, 14, 8, 10, 7, 9];
const rank = (n) => (RANK.indexOf(n) + 1) || 1000 + n;

// ---------------------------------------------------------------- rows
const titles = Object.entries(canvas.notes)
  .filter(([, n]) => n.kind === 'title1')
  .map(([, n]) => ({ y: n.y, text: n.text, num: Number(n.text.match(/^(\d+)/)?.[1]) }))
  .sort((a, b) => a.y - b.y);
const rowOf = (y) => { let r = null; for (const t of titles) if (t.y <= y) r = t; return r; };

const files = canvas.order.filter((f) => canvas.boards[f]);
const sections = new Map();
function sectionFor(t) {
  if (!sections.has(t.num)) {
    const s = SECTIONS[t.num] ?? (() => {
      const body = t.text.replace(/^\d+\s*·\s*/, '');
      const [title, ...rest] = body.split(':');
      return { id: `s${t.num}`, title: title.trim(), subtitle: rest.join(':').trim(), app: 'Rider app' };
    })();
    sections.set(t.num, { ...s, num: t.num, y: t.y, items: [], notes: [] });
  }
  return sections.get(t.num);
}

const strip = (s) => s.replace(/\s*\([^)]*\)\s*$/, '').trim();
const screens = [];
for (const f of files) {
  const b = canvas.boards[f];
  const t = rowOf(b.y); if (!t) continue;
  const id = f.replace(/\.dc\.html$/, '');
  const [code, ...rest] = (b.title ?? id).split(' · ');
  const sec = sectionFor(t);
  sec.items.push({ id, y: b.y, x: b.x });
  screens.push({ id, file: f, code: rest.length ? code.trim() : '', title: strip(rest.length ? rest.join(' · ') : code), section: sec.id, w: b.w, h: b.h, interactive: !!b.is_interactive });
}
for (const n of Object.values(canvas.notes)) {
  if (n.kind) continue;
  const t = rowOf(n.y); if (t && sections.has(t.num)) sections.get(t.num).notes.push({ y: n.y, x: n.x, text: n.text });
}

// ---------------------------------------------------------------- pages
const ids = new Set(screens.map((s) => s.id));
const pick = (html, re) => (html.match(re) || [])[1] ?? '';
for (const s of screens) {
  const raw = fs.readFileSync(path.join(src, s.file), 'utf8').replace(/\r\n/g, '\n');
  const title = pick(raw, /<title>([\s\S]*?)<\/title>/);
  const helmet = pick(raw, /<helmet>([\s\S]*?)<\/helmet>/).trim();
  let body = pick(raw, /<x-dc>([\s\S]*?)<\/x-dc>/).replace(/<helmet>[\s\S]*?<\/helmet>/, '').trim();
  const logic = pick(raw, /<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/);
  const links = new Set();
  const fix = (h) => h
    .replace(/\/_blob\/([A-Za-z0-9_-]+)/g, (_, b) => {
      if (!fs.existsSync(path.join(out, 'img', `${b}.jpg`))) console.warn(`  ! ${s.id}: image ${b} is not in public/ui-screens/img`);
      return `img/${b}.jpg`;
    })
    .replace(/href="([A-Za-z0-9_]+)\.dc\.html"/g, (_, to) => {
      if (ids.has(to)) { if (to !== s.id) links.add(to); return `href="${to}.html"`; }
      return `href="#" data-missing="${to}"`;
    });
  body = fix(body);
  const wide = s.w > PHONE_W;
  const tall = !wide && s.h > PHONE_H ? 1 : 0;
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${s.w}, initial-scale=1">
<title>${title}</title>
${fix(helmet)}
<style>
html,body{margin:0;background:#fff;-webkit-tap-highlight-color:transparent}
html[data-tall="1"],html[data-tall="1"] body{overflow-y:auto!important;overflow-x:hidden!important;height:auto}
#dc-root{width:${s.w}px}
a[data-missing]{cursor:default}
</style>
</head>
<body>
<div id="dc-root"></div>
<script type="text/x-dc-template" id="dc-tpl">${body.replace(/<\/script/gi, '<\\/script')}</script>
<script src="player.js?v=${VERSION}"></script>
<script>
${logic}
</script>
<script>DC.boot('${s.id}', ${tall});</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(out, `${s.id}.html`), page);
  s.links = [...links].sort();
}

// ---------------------------------------------------------------- manifest
for (const sec of sections.values()) { sec.list = sec.items.sort((a, b) => a.y - b.y || a.x - b.x).map((i) => i.id); sec.notes.sort((a, b) => a.y - b.y || a.x - b.x); }
const secOf = (id) => [...sections.values()].find((s) => s.list.includes(id));
const byId = new Map(screens.map((s) => [s.id, s]));
for (const mv of MOVES) {
  const ids = (mv.start ?? mv.ids).filter((id) => byId.has(id));
  const dest = mv.to ? [...sections.values()].find((s) => s.id === mv.to) : secOf(mv.after);
  if (!dest || !ids.length) continue;
  for (const s of sections.values()) s.list = s.list.filter((id) => !ids.includes(id));
  if (mv.start) dest.list.unshift(...ids);
  else dest.list.splice(dest.list.indexOf(mv.after) + 1, 0, ...ids);
  for (const id of ids) byId.get(id).section = dest.id;
  // the sign-up flow's notes explain these screens, so they lead the flow's notes too
  const src = mv.notesFrom && [...sections.values()].find((s) => s.id === mv.notesFrom);
  if (src) dest.notes.unshift(...src.notes);
}
for (const [k, s] of sections) if (!s.list.length) sections.delete(k);
const ordered = [...sections.values()].sort((a, b) => APP_ORDER.indexOf(a.app) - APP_ORDER.indexOf(b.app) || rank(a.num) - rank(b.num));
const keep = new Set(screens.map((s) => `${s.id}.html`));
for (const f of fs.readdirSync(out)) {
  if (f.endsWith('.html') && !keep.has(f)) { fs.unlinkSync(path.join(out, f)); console.log(`  removed ${f}`); }
}
const manifest = {
  version: VERSION,
  source: `${canvas.title} (Claude Design canvas)`,
  sections: ordered.map((s) => ({
    id: s.id, title: s.title, subtitle: s.subtitle, app: s.app,
    screens: s.list,
    notes: s.notes.map((n) => n.text),
  })),
  screens: screens.map(({ file, ...s }) => s),
};
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(`${screens.length} screens in ${ordered.length} flows → public/ui-screens`);
