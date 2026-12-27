// Builds the sales presentations: public/presentations/<id>/index.html (played
// on the Presentations page), a PDF, a picture of every slide, and manifest.json.
//   node scripts/presentations/build.mjs            all of them
//   node scripts/presentations/build.mjs hotels     only this one
// The words live in decks-1.mjs to decks-3.mjs. Pictures are in public/presentations/img.
// The team's own presentations (decks-4.mjs) are never committed and never put
// in public/: this code and those files can be opened without signing in. They
// are built into .team-presentations/ and uploaded with upload-team.mjs.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, pool } from './chrome.mjs';
import { DECKS as A } from './decks-1.mjs';
import { DECKS as B } from './decks-2.mjs';
import { DECKS as C } from './decks-3.mjs';

const TEAM = existsSync('scripts/presentations/decks-4.mjs') ? (await import('./decks-4.mjs')).DECKS : [];
// The Kinyarwanda twin of a presentation: the same slides, each line from rw-3.mjs (or rw-4.mjs for the team's own).
const missing = [];
const twin = (d, { RW, TITLES, PART = {} }, more = {}) => {
  if (!TITLES[d.id]) return [];
  const book = new Map([...more.RW ? pairs(more.RW) : [], ...pairs(RW)]);
  const t = (x) => { const k = x.trim(); if (!/\p{L}{2}/u.test(k) || /^(Kivu Ride|administration@kivuride\.com|Norrsken Kigali House, Kiyovu)$/.test(k)) return x; if (!book.has(k)) missing.push(`${d.id}: ${k}`); return x.replace(k, () => book.get(k) ?? k); };
  const html = (h) => h.split(/(<svg[\s\S]*?<\/svg>)/).map((p) => (p.startsWith('<svg') ? p : p.replace(/>([^<]+)</g, (_, x) => `>${t(x)}<`))).join('');
  return [{ ...d, id: `${d.id}-rw`, of: d.id, lang: 'rw', title: TITLES[d.id][0], audience: TITLES[d.id][1], file: d.file.replace('.pdf', '-Kinyarwanda.pdf'), check: `A native speaker must read the Kinyarwanda first. ${d.check ?? ''}`.trim(),
    slides: d.slides.filter((_, i) => !PART[d.id] || PART[d.id].includes(i)).map((s) => ({ ...s, name: t(s.name), say: t(`~${s.say}`).replace(/^~/, ''), html: html(s.html) })) }];
};
const pairs = (text) => text.trim().split('\n').map((l) => { const i = l.indexOf(' => '); return [l.slice(0, i), l.slice(i + 4)]; });
const RW3 = await import('./rw-3.mjs');
const RW4 = TEAM.length && existsSync('scripts/presentations/rw-4.mjs') ? await import('./rw-4.mjs') : null;
const DECKS = [...A, ...B, ...C, ...TEAM].flatMap((d) => [d, ...(d.internal ? (RW4 ? twin(d, RW4, RW3) : []) : twin(d, RW3))]);
if (missing.length) throw new Error(`No Kinyarwanda for\n${missing.join('\n')}`);
const only = process.argv.slice(2);
const OUT = resolve('public/presentations');
const PRIVATE = resolve('.team-presentations');
const dirOf = (d) => `${d.internal ? PRIVATE : OUT}/${d.id}`;
const css = readFileSync('scripts/presentations/deck.css', 'utf8');
const js = readFileSync('scripts/presentations/player.js', 'utf8');
const plain = (h) => h.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// Printer's apostrophes in the words, never inside a tag.
const curly = (h) => h.replace(/>[^<]+/g, (t) => t.replace(/(\p{L})'(\p{L})/gu, '$1’$2'));
const page = (d) => `<!doctype html><html lang="${d.lang ?? 'en'}"><head><meta charset="utf-8"><title>${d.title} · Kivu Ride</title>
<link href="../fonts/fonts.css" rel="stylesheet">
<style>${css}\n:root{${d.theme}}\n${d.css ?? ''}</style></head><body><main id="stage">
${d.slides.map((s, i) => `<section class="slide ${s.cls ?? ''}" aria-label="${s.name}">${curly(s.html)}${s.bare ? '' : `<div class="foot"><img src="../img/brand/${/photo|dark/.test(s.cls ?? '') || (d.dark && !/alt|day/.test(s.cls ?? '')) || (d.altDark && /alt/.test(s.cls ?? '')) ? 'logo-dark' : 'logo'}.png" alt="">Kivu Ride<i>${i + 1}</i></div>`}</section>`).join('\n')}
</main><script>${js}</script></body></html>`;

mkdirSync(PRIVATE, { recursive: true });
const browser = await launch();
const problems = [];
await pool(DECKS.filter((d) => !only.length || only.includes(d.id)), 2, async (d) => {
  const dir = dirOf(d);
  mkdirSync(dir, { recursive: true });
  // A team page is stored with a mark where the address of the pictures goes; for the picture-taking here it is the folder on this computer.
  const html = page(d);
  writeFileSync(`${dir}/index.html`, d.internal ? html.replaceAll('../', `${pathToFileURL(OUT).href}/`) : html);
  for (const f of readdirSync(dir)) if (/^\d+\.jpg$/.test(f)) rmSync(`${dir}/${f}`);
  const p = await browser.page(1920, 1080, 0.5);
  await p.goto(`${pathToFileURL(`${dir}/index.html`).href}?print`);
  // Anything cut off, overlapping the footer, missing or too small to read from a chair?
  const bad = await p.evaluate(`(() => { const out = [];
    document.querySelectorAll('.slide').forEach((s, i) => { const S = s.getBoundingClientRect(), foot = s.querySelector('.foot')?.getBoundingClientRect();
      const hard = [...s.querySelectorAll('.phone,.brand')].filter((e) => !e.closest('.crop')).map((e) => [e, e.getBoundingClientRect()]);
      const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) { if (!n.data.trim()) continue; const e = n.parentElement; if (e.closest('.foot,[data-free]')) continue; const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); const t = n.data.trim().slice(0, 34);
        if (r.left < S.left + 20 || r.right > S.right - 20 || r.top < S.top + 20 || r.bottom > S.bottom - 14) out.push((i + 1) + ' outside: ' + t);
        else if (foot && r.bottom > foot.top - 6 && r.right > foot.left && !e.closest('.phone')) out.push((i + 1) + ' on footer: ' + t);
        for (const [h, b] of hard) if (!h.contains(e) && r.left < b.right - 2 && r.right > b.left + 2 && r.top < b.bottom - 6 && r.bottom > b.top + 6) out.push((i + 1) + ' overlaps: ' + t);
        const c = e.closest('.phone,.card,[data-box]'); if (c) { const b = c.getBoundingClientRect(); if (r.bottom > b.bottom + 1 || r.right > b.right + 1) out.push((i + 1) + ' out of its box: ' + t); }
        if (parseFloat(getComputedStyle(e).fontSize) < 18) out.push((i + 1) + ' too small: ' + t); }
      s.querySelectorAll('img').forEach((m) => { if (!m.naturalWidth) out.push((i + 1) + ' missing picture: ' + m.getAttribute('src')); }); });
    if (!document.fonts.check('700 40px Archivo')) out.push('font not loaded'); return out; })()`);
  bad.forEach((b) => problems.push(`${d.id} ${b}`));
  const n = d.slides.length;
  for (let i = 0; i < n; i++) writeFileSync(`${dir}/${i + 1}.jpg`, await p.shot({ quality: 80, captureBeyondViewport: true, clip: { x: 0, y: i * 1080, width: 1920, height: 1080, scale: 1 } }));
  // Some PDF readers (Windows' own) drop a see-through shade over a photo, so in the PDF the shade is part of the photo.
  for (let i = 0; i < n; i++) {
    if (!(await p.evaluate(`(() => { const s = document.querySelectorAll('.slide')[${i}]; if (!s.querySelector('.bgp')) return false; for (const e of s.children) if (!e.matches('.bgp,.veil')) e.style.visibility = 'hidden'; return true; })()`))) continue;
    const flat = (await p.shot({ quality: 86, captureBeyondViewport: true, clip: { x: 0, y: i * 1080, width: 1920, height: 1080, scale: 2 } })).toString('base64');
    await p.evaluate(`(async () => { const s = document.querySelectorAll('.slide')[${i}], m = s.querySelector('.bgp'); m.style.cssText = ''; m.src = 'data:image/jpeg;base64,${flat}'; await m.decode(); s.querySelector('.veil')?.remove(); for (const e of s.children) e.style.visibility = ''; })()`);
  }
  // Printing fails now and then when the computer is short of memory: wait, then try again.
  const print = async (left) => { try { return await p.pdf({}); } catch (e) { if (!left) throw e; await new Promise((r) => setTimeout(r, 3000)); return print(left - 1); } };
  writeFileSync(`${dir}/${d.file}`, await print(2));
  if (d.internal) writeFileSync(`${dir}/index.html`, html.replaceAll('../', '{{SITE}}/'));
  await p.close();
});
await browser.close();

const card = (d) => ({
  id: d.id, title: d.title, audience: d.audience, group: d.group, description: d.description, goal: d.goal, minutes: d.minutes, keywords: d.keywords, color: d.color, by: d.by ?? null, of: d.of ?? null,
  file: d.file, size: statSync(`${dirOf(d)}/${d.file}`).size, check: d.check ?? null,
  slides: d.slides.map((s) => ({ name: s.name, say: s.say, text: plain(s.html) })),
});
const done = DECKS.filter((d) => existsSync(`${dirOf(d)}/${d.file}`));
const version = new Date().toISOString();
const manifest = { version, presentations: done.filter((d) => !d.internal).map(card) };
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest));
if (TEAM.length) writeFileSync(`${PRIVATE}/list.json`, JSON.stringify(done.filter((d) => d.internal).map((d, i) => ({ id: d.id, sort: i + 1, everyone: !!d.see.all, departments: d.see.dept ?? [], duties: d.see.duty ?? [], info: { ...card(d), version } }))));
for (const d of done) console.log(d.id.padEnd(22), String(d.slides.length).padStart(2), 'slides', (statSync(`${dirOf(d)}/${d.file}`).size / 1e6).toFixed(1), 'MB');
console.log(problems.length ? `\nTO FIX\n${problems.join('\n')}` : '\nNo layout problems.');
