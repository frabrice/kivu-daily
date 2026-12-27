// The second family of presentations: white, the exact Kivu Ride green, short
// lines, and one idea in all of them: every ride is a chain of five links.
import { arcs, brand, icon } from './kit.mjs';
export const NAVY = '#14233A', GREEN = '#517A4F', PALE = '#EDF3EC';
export const theme = `--bg:#fff;--ink:${NAVY};--mut:#54606F;--line:#DDE4DB;--acc:${GREEN};--on:#fff;--bg2:${GREEN};--ink2:#fff;--mut2:rgba(255,255,255,.86);--line2:rgba(255,255,255,.32);--acc2:#fff;--pacc:#fff`;
export const css = `em{font-family:inherit;font-style:normal;font-weight:inherit;font-size:1em}h1{font-size:140px}h2{font-size:80px}
.chain{position:relative;display:grid;grid-template-columns:repeat(5,1fr)}.chain:before{content:'';position:absolute;left:0;right:0;top:75px;height:10px;background:var(--line)}
.ln{position:relative;padding-right:26px}.ln i{display:flex;align-items:center;justify-content:center;width:160px;height:160px;border-radius:50%;background:var(--bg);border:10px solid var(--line);margin-bottom:40px}.ln .ic{width:64px;height:64px;stroke:var(--mut)}
.ln h3{font-size:50px;font-weight:750}.ln p{font-size:32px;line-height:1.3;margin-top:12px}.ln.on i{background:var(--acc);border-color:var(--acc)}.ln.on .ic{stroke:#fff}.ln.on h3{color:var(--acc)}.ln.on p{color:var(--ink);font-weight:560}
.li h3{font-size:42px}.li p{font-size:32px;line-height:1.36}
.alt .ln.on p{color:#fff}.alt .ln p{color:rgba(255,255,255,.8)}.alt .chain:before{background:var(--line)}.alt .ln i{background:${GREEN}}.alt .ln.on i{background:#fff;border-color:#fff}.alt .ln.on .ic{stroke:${GREEN}}
.sw{display:grid;grid-template-columns:1fr 1fr;gap:0 90px}.sw>div{border-top:2px solid var(--line);padding:24px 0;font-size:37px;line-height:1.28}.sw .no{color:var(--mut);text-decoration:line-through;text-decoration-thickness:2px;text-decoration-color:#B4443A}.sw .yes{font-weight:620}.sw .hd{border:0;padding:0 0 18px;font-size:26px;color:var(--mut);text-decoration:none}
.bd{background:#fff;color:${NAVY};border-radius:26px;box-shadow:0 24px 70px rgba(20,35,58,.16),0 0 0 2px #E4EAE2;overflow:hidden}.bd .t{background:${NAVY};color:#fff;font-size:28px;font-weight:650;padding:24px 34px}
.bd .r{display:flex;align-items:center;gap:20px;padding:23px 34px;border-top:2px solid #EBEFE9;font-size:28px}.bd .r b{font-weight:640}.bd .r small{display:block;font-size:22px;color:#54606F;margin-top:3px}
.pl{margin-left:auto;flex:none;font-size:22px;font-weight:650;padding:7px 18px;border-radius:99px;background:${PALE};color:#3D613C}.pl.w{background:#FBEBCF;color:#7A5210}.pl.b{background:#F8DEDA;color:#94342A}
.qz>div{display:flex;align-items:center;gap:60px;border-top:2px solid var(--line);padding:42px 0}.qz b{width:120px;font-size:130px;font-weight:850;line-height:.9;color:var(--acc)}.qz p{font-size:50px;line-height:1.22;color:var(--ink);font-weight:560;letter-spacing:-.01em;max-width:1400px}
.tl{display:grid;gap:0 72px}.tl h3{font-size:50px;margin:36px 0 14px;letter-spacing:-.015em}.tl p{font-size:35px;line-height:1.36}`;

const LINKS = [['hand', 'Ask', 'The app, 6023 or WhatsApp'], ['zap', 'Answer', 'The nearest drivers get the request'], ['car-front', 'Arrive', 'A trained driver, a clean electric car'], ['route', 'Ride', 'Right rider, right place, calm road'], ['phone-call', 'After', 'We call, we fix, we learn']];
/** Every ride is a chain. `on`: { 1: 'what this person does in the first link', ... } */
export const chain = (on) => `<div class="chain">${LINKS.map(([i, t, d], n) => `<div class="ln ${on[n + 1] ? 'on' : ''}"><i>${icon(i)}</i><h3>${t}</h3><p>${on[n + 1] || d}</p></div>`).join('')}</div>`;
export const hills = (cx = 1920, cy = 1080, r = [300, 470, 640, 810], cols = [GREEN, '#A9C2A7', '#D3E0D1', PALE], w = 100) => arcs(cx, cy, r, w, cols);
export const cover = (h, sub, art = hills(), size = 170) => `${art}<div class="in" style="padding-bottom:96px">${brand('logo')}<h1 class="mta" style="font-size:${size}px;max-width:1500px">${h}</h1><p class="big" style="margin-top:34px;max-width:1000px">${sub}</p></div>`;
export const line = (h, sub = '', art = '') => `${art}<div class="in"><h1 style="margin:auto 0 ${sub ? 0 : 'auto'};max-width:1560px">${h}</h1>${sub ? `<p class="big" style="margin:40px 0 auto;max-width:1160px">${sub}</p>` : ''}</div>`;
export const head = (h, body, sub = '') => `<div class="in"><h2 style="max-width:1500px">${h}</h2>${sub ? `<p class="big" style="margin-top:20px;max-width:1300px">${sub}</p>` : ''}<div style="margin:auto 0">${body}</div></div>`;
/** Words on the left, something to look at on the right. */
export const side = (h, left, right, w = 760) => `<div class="in"><div class="row ac" style="height:100%;gap:100px"><div class="f1"><h2>${h}</h2><div style="margin-top:36px">${left}</div></div><div style="width:${w}px;flex:none">${right}</div></div></div>`;
export const swap = (no, yes, rows) => `<div class="sw"><div class="hd">${no}</div><div class="hd">${yes}</div>${rows.map(([a, b]) => `<div class="no">${a}</div><div class="yes">${b}</div>`).join('')}</div>`;
export const board = (t, rows) => `<div class="bd"><div class="t">${t}</div>${rows.map(([a, b, p, c = '']) => `<div class="r"><div><b>${a}</b>${b ? `<small>${b}</small>` : ''}</div>${p ? `<span class="pl ${c}">${p}</span>` : ''}</div>`).join('')}</div>`;
export const quiz = (qs) => `<div class="qz">${qs.map((q, i) => `<div><b>${'ABC'[i]}</b><p>${q}</p></div>`).join('')}</div>`;
/** Things that happen one after the other, on a ruler: [when, title, detail]. */
export const ruler = (rows, last = true) => `<div style="display:grid;grid-template-columns:repeat(${rows.length},1fr)">${rows.map(([w, t, d], i) => `<div style="padding-right:44px"><div style="font-size:${rows.length > 4 ? 60 : 72}px;font-weight:800;letter-spacing:-.03em;color:var(--acc);white-space:nowrap">${w}</div><div style="height:12px;margin:26px ${i < rows.length - 1 ? -44 : 0}px 34px 0;background:${last && i === rows.length - 1 ? 'var(--acc)' : 'var(--line)'}"></div><h3 style="font-size:${rows.length > 4 ? 38 : 44}px">${t}</h3><p style="font-size:${rows.length > 4 ? 31 : 34}px;line-height:1.36;margin-top:14px">${d}</p></div>`).join('')}</div>`;
/** Three or four ideas side by side, big. */
export const tiles = (items) => `<div class="tl" style="grid-template-columns:repeat(${items.length},1fr)">${items.map(([i, t, d = '']) => `<div>${icon(i, 'width:88px;height:88px')}<h3>${t}</h3><p>${d}</p></div>`).join('')}</div>`;
export const rows = (items) => items.map(([i, t, d = '']) => `<div class="li" style="padding:22px 0">${icon(i)}<div><h3>${t}</h3>${d ? `<p>${d}</p>` : ''}</div></div>`).join('');
export const example = (t = 'An example. The names and numbers are invented.') => `<p class="note" style="margin-top:22px">${t}</p>`;
/** The last slide of an internal presentation: what each person says yes to. */
export const promise = (h, items) => `${hills(1920, 0, [330, 500, 670], ['rgba(255,255,255,.34)', 'rgba(255,255,255,.2)', 'rgba(255,255,255,.1)'])}<div class="in"><h1 style="max-width:1300px">${h}</h1><div class="mta" style="max-width:1300px">${items.map((t) => `<div style="border-top:2px solid var(--line);padding:26px 0;font-size:42px;font-weight:620;line-height:1.25">${t}</div>`).join('')}</div></div>`;
