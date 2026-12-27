// Draws the door sticker and the show plate used by photos.py, with the real logo and lettering.
import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from './chrome.mjs';
const D = 'scripts/presentations/photos-src';
const base = pathToFileURL(resolve('public/presentations')).href;
const badge = (a, b) => `<div style="background:#14213A;color:#fff;border-radius:16px;padding:16px 24px 18px;line-height:1"><div style="font-size:27px;font-weight:500">${a}</div><div style="font-size:49px;font-weight:700;margin-top:7px;white-space:nowrap">${b}</div></div>`;
const html = `<!doctype html><link rel="stylesheet" href="${base}/fonts/fonts.css"><body style="margin:0;background:#fff;font-family:Archivo;color:#1C2A3E">
<div style="width:1100px;height:500px;position:relative"><div style="position:absolute;left:0;top:28px;width:270px;text-align:center"><img src="${base}/img/brand/logo.png" style="width:270px"><div style="font-size:67px;font-weight:600;margin-top:40px;white-space:nowrap;letter-spacing:-1px">Kivu Ride</div></div>
<div style="position:absolute;left:322px;top:0;width:10px;height:500px;background:#1C2A3E"></div>
<div style="position:absolute;left:378px;top:96px;font-size:103px;font-weight:600;line-height:1;white-space:nowrap">Hotline: 6023</div>
<div style="position:absolute;left:378px;top:244px;display:flex;gap:22px">${badge('GET IT ON', 'Google Play')}${badge('Download on the', 'App Store')}</div></div>
<div style="width:1100px;height:280px;position:relative;font-size:178px;font-weight:700;text-align:center;line-height:272px;letter-spacing:4px;color:#111;font-stretch:80%"><div style="position:absolute;inset:4px;border:9px solid #111;border-radius:22px"></div>KIVU RIDE</div>`;
writeFileSync(`${D}/decal.html`, html);
const b = await launch(); const p = await b.page(1100, 780, 1);
await p.goto(pathToFileURL(resolve(`${D}/decal.html`)).href);
writeFileSync(`${D}/decal.jpg`, await p.shot({ quality: 97 })); await b.close(); rmSync(`${D}/decal.html`);
