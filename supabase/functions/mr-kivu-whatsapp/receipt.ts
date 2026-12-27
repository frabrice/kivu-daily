import { type PDFFont, PDFDocument, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { type Brand, COLORS, footerLines } from "../mr-kivu/brand.ts";
import { LOGO_H, LOGO_PNG, LOGO_W } from "../mr-kivu/brand-assets.ts";
import type { ReceiptLines } from "./receipt-lines.ts";

// The rider's receipt: one A5 page with the logo, motto and company details.
const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);

export async function renderReceipt(r: ReceiptLines, brand: Brand): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Kivu Ride ${r.title} ${r.number}`);
  const page = pdf.addPage([420, 595]);
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(LOGO_PNG);
  const L = 36, R = 384;
  const fit = (t: string, f: PDFFont, size: number, max: number) => { let s = t; while (s.length > 1 && f.widthOfTextAtSize(s, size) > max) s = s.slice(0, -1); return s === t ? t : `${s.slice(0, -1)}...`; };
  const right = (t: string, y: number, f: PDFFont, size: number, c: string) => page.drawText(t, { x: R - f.widthOfTextAtSize(t, size), y, size, font: f, color: hex(c) });

  page.drawRectangle({ x: 0, y: 589, width: 84, height: 6, color: hex(COLORS.green) });
  page.drawRectangle({ x: 84, y: 589, width: 126, height: 6, color: hex(COLORS.sage) });
  page.drawRectangle({ x: 210, y: 589, width: 210, height: 6, color: hex(COLORS.navy) });
  const lh = Math.round(48 * LOGO_H / LOGO_W);
  page.drawImage(logo, { x: L, y: 562 - lh, width: 48, height: lh });
  page.drawText("KIVU RIDE", { x: 96, y: 540, size: 16, font: bold, color: hex(COLORS.navy) });
  page.drawText("Beyond Transport, Into the Future", { x: 96, y: 526, size: 8.5, font, color: hex(COLORS.muted) });
  right(r.title, 540, bold, 12, COLORS.green);
  right(r.number, 526, font, 8.5, COLORS.muted);

  let y = 486;
  if (r.test) {
    page.drawRectangle({ x: L, y: y - 6, width: R - L, height: 22, color: rgb(1, 0.93, 0.8) });
    let size = 9.5;
    while (size > 6 && bold.widthOfTextAtSize(r.test, size) > R - L - 20) size -= 0.25;
    page.drawText(r.test, { x: L + 10, y: y + 1, size, font: bold, color: rgb(0.6, 0.3, 0) });
    y -= 34;
  }
  for (const [label, value] of r.rows) {
    page.drawText(label, { x: L, y, size: 9.5, font, color: hex(COLORS.muted) });
    page.drawText(fit(value, font, 10, R - 130), { x: 130, y, size: 10, font, color: hex(COLORS.ink) });
    page.drawLine({ start: { x: L, y: y - 9 }, end: { x: R, y: y - 9 }, thickness: 0.5, color: hex(COLORS.line) });
    y -= 27;
  }
  page.drawRectangle({ x: L, y: y - 26, width: R - L, height: 36, color: hex(COLORS.greenTint) });
  page.drawText(r.totalLabel, { x: L + 12, y: y - 13, size: 11, font: bold, color: hex(COLORS.navy) });
  const tw = bold.widthOfTextAtSize(r.total, 14);
  page.drawText(r.total, { x: R - 12 - tw, y: y - 14, size: 14, font: bold, color: hex(COLORS.navy) });

  const [a, b] = footerLines(brand);
  page.drawText(fit(a, font, 7, R - L), { x: L, y: 34, size: 7, font, color: hex(COLORS.muted) });
  page.drawText(fit(b, font, 7, R - L), { x: L, y: 23, size: 7, font, color: hex(COLORS.muted) });
  return await pdf.save();
}
