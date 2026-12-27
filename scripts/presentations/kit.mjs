// Building blocks shared by every presentation.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const IMG = '../img/';

export const photo = (n) => `${IMG}photo/${n}.jpg`;
export const icon = (n, st = '') => {
  const file = (x) => readFileSync(`node_modules/lucide-react/dist/esm/icons/${x}.js`, 'utf8');
  let src = file(n);
  const alias = src.match(/from '\.\/([\w-]+)\.js'/); // some names point to a renamed icon
  if (alias) src = file(alias[1]);
  const body = [...src.matchAll(/\[\s*"(path|circle|rect|line|polyline|polygon|ellipse)",\s*\{([\s\S]*?)\}\s*\]/g)]
    .map(([, t, a]) => `<${t} ${[...a.matchAll(/(\w+): "([^"]*)"/g)].filter((x) => x[1] !== 'key').map((x) => `${x[1]}="${x[2]}"`).join(' ')}/>`).join('');
  if (!body) throw new Error(`No icon ${n}`);
  return `<svg class="ic" viewBox="0 0 24 24" style="${st}">${body}</svg>`;
};
export const brand = (logo = 'logo-dark') => `<div class="brand"><img src="${IMG}brand/${logo}.png" alt=""><div><b>Kivu Ride</b><span>Beyond Transport, Into the Future</span></div></div>`;
export const phone = (id, h = 800, st = '') => `<div class="phone" style="height:${h}px;width:${Math.round((h - 26) * 0.4187 + 26)}px;${st}"><img src="${IMG}app/${id}.jpg" alt=""></div>`;
export const li = (ic, t, d = '') => `<div class="li">${ic ? icon(ic) : ''}<div><h3>${t}</h3>${d ? `<p>${d}</p>` : ''}</div></div>`;
export const bg = (n, veil, pos = 'center') => `<img class="bgp" src="${photo(n)}" style="object-position:${pos}" alt=""><div class="veil" style="background:${veil}"></div>`;
/** A whole car, never cropped: the photo at the top right, melting into the slide's own colour. rgb: '11,22,38'. */
export const scene = (n, w, rgb, top = 0) => { const h = Math.round(w * 1238 / 2200), x = 1920 - w; return `<img class="bgp sc" src="${photo(n)}" style="inset:auto;left:${x}px;top:${top}px;width:${w}px;height:${h}px" alt=""><div class="veil" style="background:linear-gradient(90deg,rgb(${rgb}) ${x}px,rgba(${rgb},.55) ${x + 80}px,rgba(${rgb},0) ${x + 190}px),linear-gradient(180deg,rgba(${rgb},0) ${top + h - 210}px,rgba(${rgb},.6) ${top + h - 90}px,rgb(${rgb}) ${top + h - 4}px)${top ? `,linear-gradient(180deg,rgb(${rgb}) ${top}px,rgba(${rgb},0) ${top + 130}px)` : ''}"></div>`; };
/** The cut-out car standing on its own soft shadow. */
export const car = (w, st) => `<div style="position:absolute;z-index:2;width:${w}px;${st}"><div style="position:absolute;left:7%;right:5%;bottom:-1%;height:13%;border-radius:50%;background:radial-gradient(closest-side,rgba(12,18,28,.42),rgba(12,18,28,0))"></div><img src="${IMG}brand/car.png" alt="" style="position:relative;display:block;width:100%"></div>`;
/** The hills of the logo, as big rings. */
export const arcs = (cx, cy, radii, w, colors, st = '') => `<svg class="arcs" style="left:0;top:0;${st}" width="1920" height="1080">${radii.map((r, i) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="${w}"/>`).join('')}</svg>`;
export const sample = (t = 'App design, sample data.') => `<p class="note">${t}</p>`;

export const chat = (msgs, st = '') => `<div class="scr chat" style="${st}"><div class="top"><img src="${IMG}brand/logo.png" alt=""><div>Mr. Kivu<small>0799 526 171</small></div></div><div class="msgs">${msgs.map((m) => (Array.isArray(m) ? `<div class="btns">${m.map((x) => `<span>${x}</span>`).join('')}</div>` : m[0] === '>' ? `<div class="m u">${m.slice(1)}</div>` : `<div class="m">${m}</div>`)).join('')}</div></div>`;
export const chatPhone = (msgs, h = 860, w = 480, st = '') => `<div class="phone" style="height:${h}px;width:${w}px;${st}">${chat(msgs)}</div>`;

const require = createRequire(import.meta.url);
/** A QR code that opens a link (drawn by the maker inside pdfmake). */
export const qr = (text, size, color = '#14233A') => {
  const { measure } = require('../../node_modules/pdfmake/src/qrEnc.js');
  const q = measure({ qr: text, eccLevel: 'M', fit: 400 });
  const n = q._height;
  const rects = q._canvas.slice(1).map((c) => `M${c.x} ${c.y}h${c.w}v${c.h}h-${c.w}z`).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${rects}" fill="${color}"/></svg>`;
};
export const WA = 'https://wa.me/250799526171';

/** Last slide: one next step and every way to reach us. */
export const contact = () => `<div class="kv"><span>Call</span><b><a href="tel:6023">6023</a></b><span>WhatsApp the team</span><b><a href="https://wa.me/250799526948">0799 526 948</a></b><span>Email</span><b><a href="mailto:administration@kivuride.com">administration@kivuride.com</a></b><span>Visit</span><b>Norrsken Kigali House, Kiyovu</b></div>`;
