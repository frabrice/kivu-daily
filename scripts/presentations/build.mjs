// Builds the sales presentations: public/presentations/<id>/index.html (played
// on the Presentations page), a PDF, a picture of every slide, and manifest.json.
//   node scripts/presentations/build.mjs            all of them
//   node scripts/presentations/build.mjs hotels     only this one
// The words live in decks-1.mjs and decks-2.mjs. Pictures are in public/presentations/img.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, pool } from './chrome.mjs';
import { DECKS as A } from './decks-1.mjs';
import { DECKS as B } from './decks-2.mjs';

const DECKS = [...A, ...B];
const only = process.argv.slice(2);
const OUT = resolve('public/presentations');
const css = readFileSync('scripts/presentations/deck.css', 'utf8');
const js = readFileSync('scripts/presentations/player.js', 'utf8');
const plain = (h) => h.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// Printer's apostrophes in the words, never inside a tag.
const curly = (h) => h.replace(/>[^<]+/g, (t) => t.replace(/(\p{L})'(\p{L})/gu, '$1’$2'));
const page = (d) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${d.title} · Kivu Ride</title>
<link href="../fonts/fonts.css" rel="stylesheet">
<style>${css}\n:root{${d.theme}}\n${d.css ?? ''}</style></head><body><main id="stage">
${d.slides.map((s, i) => `<section class="slide ${s.cls ?? ''}" aria-label="${s.name}">${curly(s.html)}${s.bare ? '' : `<div class="foot"><img src="../img/brand/${/photo|dark/.test(s.cls ?? '') || (d.dark && !/alt|day/.test(s.cls ?? '')) || (d.altDark && /alt/.test(s.cls ?? '')) ? 'logo-dark' : 'logo'}.png" alt="">Kivu Ride<i>${i + 1}</i></div>`}</section>`).join('\n')}
</main><script>${js}</script></body></html>`;

const browser = await launch();
const problems = [];
await pool(DECKS.filter((d) => !only.length || only.includes(d.id)), 4, async (d) => {
  const dir = `${OUT}/${d.id}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/index.html`, page(d));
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
    await p.evaluate(`(async () => { const s = document.querySelectorAll('.slide')[${i}], m = s.querySelector('.bgp'); m.style.objectPosition = 'center'; m.src = 'data:image/jpeg;base64,${flat}'; await m.decode(); s.querySelector('.veil')?.remove(); for (const e of s.children) e.style.visibility = ''; })()`);
  }
  writeFileSync(`${dir}/${d.file}`, await p.pdf({}));
  await p.close();
});
await browser.close();

const manifest = { version: new Date().toISOString(), presentations: DECKS.filter((d) => existsSync(`${OUT}/${d.id}/${d.file}`)).map((d) => ({
  id: d.id, title: d.title, audience: d.audience, group: d.group, description: d.description, goal: d.goal, minutes: d.minutes, keywords: d.keywords, color: d.color,
  file: d.file, size: statSync(`${OUT}/${d.id}/${d.file}`).size, check: d.check ?? null,
  slides: d.slides.map((s) => ({ name: s.name, say: s.say, text: plain(s.html) })),
})) };
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest));
for (const m of manifest.presentations) console.log(m.id.padEnd(10), String(m.slides.length).padStart(2), 'slides', (m.size / 1e6).toFixed(1), 'MB');
console.log(problems.length ? `\nTO FIX\n${problems.join('\n')}` : '\nNo layout problems.');
