import ExcelJS from "npm:exceljs@4.4.0";
import { type PDFFont, type PDFImage, type PDFPage, PDFDocument, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import type { Plan } from "./files.ts";
import { type Brand, COLORS, footerLines } from "./brand.ts";
import { LOGO_H, LOGO_PNG, LOGO_W, WATERMARK_PNG } from "./brand-assets.ts";

// Draws a planned file (files.ts) as Excel or PDF, as a Kivu Ride document:
// the logo, the brand colours, a faint logo watermark, and a footer with the
// Call Center, phone, email, address and website on every page. Only the
// planned columns and rows reach here.

export type Cells = (string | number | null)[][];
export type Meta = { madeFor: string; madeAt: string; leftOut: string[]; capped: boolean; brand: Brand };

const period = (plan: Plan) => (plan.from ? (plan.from === plan.to ? plan.from : `${plan.from} to ${plan.to}`) : "Today, as it stands");
const rowsText = (rows: number, capped: boolean) => `${rows.toLocaleString("en-US")} ${rows === 1 ? "row" : "rows"}${capped ? " (the first 5,000)" : ""}`;
const notes = (meta: Meta) => [
  "Made by Mr. Kivu from live Kivu Daily data, showing only what this person is allowed to see. For internal use only.",
  meta.leftOut.length ? `Left out because this person cannot see driver money: ${meta.leftOut.join(", ")}.` : null,
].filter(Boolean) as string[];

// ---------- Excel ----------

const argb = (hex: string) => ({ argb: `FF${hex}` });
const fill = (hex: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: argb(hex) });
const hf = (s: string) => s.replace(/&/g, "&&");

export async function renderXlsx(plan: Plan, cells: Cells, sums: (number | null)[], meta: Meta): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Mr. Kivu (Kivu Daily)";
  wb.company = meta.brand.name;
  wb.title = `Kivu Ride - ${plan.title}`;
  wb.created = new Date();
  const n = Math.max(plan.columns.length, 1);
  const span = Math.max(n, 6);
  const HEAD = 7;
  const ws = wb.addWorksheet(plan.dataset.label.slice(0, 31), {
    views: [{ state: "frozen", ySplit: HEAD, showGridLines: false }],
    properties: { defaultRowHeight: 18 },
    pageSetup: {
      paperSize: 9, orientation: plan.columns.length > 5 ? "landscape" : "portrait",
      fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEAD}:${HEAD}`,
      margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.7, header: 0.25, footer: 0.3 },
    },
  });
  const [line1, line2] = footerLines(meta.brand);
  ws.headerFooter = {
    oddHeader: `&L&8&K${COLORS.navy}KIVU RIDE&R&8&K${COLORS.muted}${hf(plan.title)}`,
    oddFooter: `&L&7&K${COLORS.muted}${hf(line1)}\n${hf(line2)}&R&7&K${COLORS.muted}Page &P of &N`,
  };
  ws.columns = Array.from({ length: span }, (_, i) => ({ width: plan.columns[i]?.width ?? 14 }));
  if ((plan.columns[0]?.width ?? 14) < 11) ws.getColumn(1).width = 11; // room for the logo

  // Row 1: the three-colour band from the invoices.
  ws.getRow(1).height = 5;
  for (let c = 1; c <= span; c++) ws.getCell(1, c).fill = fill(c <= Math.ceil(span * 0.2) ? COLORS.green : c <= Math.ceil(span * 0.5) ? COLORS.sage : COLORS.navy);

  // Rows 2-3: logo, name, tagline.
  ws.getRow(2).height = 30;
  ws.getRow(3).height = 18;
  ws.mergeCells(2, 1, 3, 1);
  const logo = wb.addImage({ base64: LOGO_PNG, extension: "png" });
  ws.addImage(logo, { tl: { col: 0.12, row: 1.15 }, ext: { width: 56, height: Math.round(56 * LOGO_H / LOGO_W) }, editAs: "oneCell" });
  ws.mergeCells(2, 2, 2, span);
  const name = ws.getCell(2, 2);
  name.value = "KIVU RIDE";
  name.font = { name: "Calibri", bold: true, size: 18, color: argb(COLORS.navy) };
  name.alignment = { vertical: "bottom" };
  ws.mergeCells(3, 2, 3, span);
  const tag = ws.getCell(3, 2);
  tag.value = meta.brand.tagline;
  tag.font = { name: "Calibri", italic: true, size: 9, color: argb(COLORS.muted) };
  tag.alignment = { vertical: "top" };

  // Rows 4-5: title and what is in it.
  ws.getRow(4).height = 28;
  ws.mergeCells(4, 1, 4, span);
  const title = ws.getCell(4, 1);
  title.value = plan.title;
  title.font = { name: "Calibri", bold: true, size: 15, color: argb(COLORS.navy) };
  title.alignment = { vertical: "bottom" };
  title.border = { top: { style: "thin", color: argb(COLORS.line) } };
  ws.mergeCells(5, 1, 5, span);
  const sub = ws.getCell(5, 1);
  sub.value = [period(plan), rowsText(cells.length, meta.capped), `Prepared for ${meta.madeFor}`, meta.madeAt].join("   ·   ");
  sub.font = { name: "Calibri", size: 9, color: argb(COLORS.muted) };
  ws.getRow(6).height = 8;

  // The table.
  const head = ws.getRow(HEAD);
  head.height = 24;
  plan.columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.label;
    cell.font = { name: "Calibri", bold: true, size: 10, color: argb("FFFFFF") };
    cell.fill = fill(COLORS.navy);
    cell.alignment = { vertical: "middle", horizontal: c.kind === "number" ? "right" : "left", wrapText: true, indent: 1 };
  });
  const bottom = { bottom: { style: "hair" as const, color: argb("D5DBE1") } };
  for (const r of cells) {
    const row = ws.addRow(r.map((v) => v ?? ""));
    row.height = 18;
    plan.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { name: "Calibri", size: 10, color: argb(COLORS.ink) };
      cell.border = bottom;
      cell.alignment = { vertical: "middle", horizontal: c.kind === "number" ? "right" : "left", indent: 1 };
      if (c.kind === "number") cell.numFmt = "#,##0";
    });
  }
  if (sums.some((s) => s != null)) {
    const row = ws.addRow(sums.map((s, i) => (i === 0 && s == null ? "Total" : s ?? "")));
    row.height = 22;
    plan.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { name: "Calibri", bold: true, size: 10.5, color: argb(COLORS.navy) };
      cell.fill = fill(COLORS.greenTint);
      cell.border = { top: { style: "medium", color: argb(COLORS.green) } };
      cell.alignment = { vertical: "middle", horizontal: c.kind === "number" ? "right" : "left", indent: 1 };
      if (c.kind === "number") cell.numFmt = "#,##0";
    });
  }
  if (cells.length) ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: HEAD, column: plan.columns.length } };

  // Notes, then the company's details.
  ws.addRow([]);
  for (const line of notes(meta)) {
    const r = ws.addRow([line]);
    ws.mergeCells(r.number, 1, r.number, span);
    r.getCell(1).font = { name: "Calibri", size: 8.5, italic: true, color: argb(COLORS.muted) };
  }
  ws.addRow([]);
  const band = ws.addRow([]);
  band.height = 3;
  for (let c = 1; c <= span; c++) band.getCell(c).fill = fill(COLORS.green);
  for (const [i, line] of [line1, line2].entries()) {
    const r = ws.addRow([line]);
    ws.mergeCells(r.number, 1, r.number, span);
    r.getCell(1).font = { name: "Calibri", size: 9, bold: i === 0, color: argb(i === 0 ? COLORS.navy : COLORS.muted) };
  }

  // A faint logo behind the sheet (Excel shows it on screen).
  ws.addBackgroundImage(wb.addImage({ base64: WATERMARK_PNG, extension: "png" }));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// ---------- PDF ----------

// pdf-lib's standard fonts speak WinAnsi only: fold everything else.
const MAP: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "·": "·", "•": "-", "→": "->" };
export const pdfSafe = (s: string) =>
  s.replace(/[‘’“”–—…•→]/g, (c) => MAP[c] ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const C = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, hex(v)])) as Record<keyof typeof COLORS, ReturnType<typeof rgb>>;
const WHITE = rgb(1, 1, 1);

function wrap(text: string, font: PDFFont, size: number, w: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > w && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export async function renderPdf(plan: Plan, cells: Cells, sums: (number | null)[], meta: Meta): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Kivu Ride - ${pdfSafe(plan.title)}`);
  doc.setAuthor(`${pdfSafe(meta.brand.name)} - Mr. Kivu`);
  doc.setCreator("Kivu Daily");
  doc.setProducer("Kivu Daily");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const logo: PDFImage = await doc.embedPng(LOGO_PNG);
  const wide = plan.columns.length > 5;
  const [W, H] = wide ? [841.89, 595.28] : [595.28, 841.89];
  const M = 36, size = 8, rowH = 15, FOOT = 70;

  const totalW = plan.columns.reduce((s, c) => s + (c.width ?? 14), 0);
  const widths = plan.columns.map((c) => ((c.width ?? 14) / totalW) * (W - 2 * M));
  const fmt = (v: string | number | null) => (v == null ? "" : typeof v === "number" ? v.toLocaleString("en-US") : pdfSafe(v));
  const fit = (s: string, w: number, f = font, sz = size) => {
    if (f.widthOfTextAtSize(s, sz) <= w - 8) return s;
    let t = s;
    while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, sz) > w - 8) t = t.slice(0, -1);
    return `${t}...`;
  };
  const right = (p: PDFPage, s: string, x: number, y: number, f: PDFFont, sz: number, color = C.muted) =>
    p.drawText(s, { x: x - f.widthOfTextAtSize(s, sz), y, size: sz, font: f, color });

  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = doc.addPage([W, H]);
    // Faint logo in the middle of every page, under everything else.
    const ww = Math.min(W, H) * 0.62, wh = ww * LOGO_H / LOGO_W;
    page.drawImage(logo, { x: (W - ww) / 2, y: (H - wh) / 2 - 20, width: ww, height: wh, opacity: 0.045 });
    // The three-colour band from the invoices.
    page.drawRectangle({ x: 0, y: H - 5, width: W * 0.2, height: 5, color: C.green });
    page.drawRectangle({ x: W * 0.2, y: H - 5, width: W * 0.3, height: 5, color: C.sage });
    page.drawRectangle({ x: W * 0.5, y: H - 5, width: W * 0.5, height: 5, color: C.navy });
  };
  const tableHead = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 19, color: C.navy });
    let x = M;
    plan.columns.forEach((c, i) => {
      const s = fit(pdfSafe(c.label), widths[i], bold, 7.5);
      if (c.kind === "number") right(page, s, x + widths[i] - 4, y, bold, 7.5, WHITE);
      else page.drawText(s, { x: x + 4, y, size: 7.5, font: bold, color: WHITE });
      x += widths[i];
    });
    y -= 19;
  };
  const firstHeader = () => {
    newPage();
    const lh = 40, lw = lh * LOGO_W / LOGO_H;
    page.drawImage(logo, { x: M, y: H - 26 - lh, width: lw, height: lh });
    page.drawText("KIVU RIDE", { x: M + lw + 10, y: H - 46, size: 17, font: bold, color: C.navy });
    page.drawText(pdfSafe(meta.brand.tagline), { x: M + lw + 10, y: H - 59, size: 7.5, font: italic, color: C.muted });
    right(page, "INTERNAL REPORT", W - M, H - 40, bold, 7.5, C.sage);
    right(page, pdfSafe(`Kivu Daily  ·  ${meta.madeAt}`), W - M, H - 52, font, 7.5);
    page.drawLine({ start: { x: M, y: H - 78 }, end: { x: W - M, y: H - 78 }, thickness: 0.6, color: C.line });

    y = H - 106;
    for (const l of wrap(pdfSafe(plan.title), bold, 19, W - 2 * M).slice(0, 2)) { page.drawText(l, { x: M, y, size: 19, font: bold, color: C.navy }); y -= 23; }
    page.drawRectangle({ x: M, y: y + 12, width: 36, height: 2.5, color: C.green });
    y -= 10;

    // Four facts in soft boxes.
    const facts: [string, string][] = [["PERIOD", period(plan)], ["ROWS", rowsText(cells.length, meta.capped)], ["PREPARED FOR", meta.madeFor], ["PREPARED ON", meta.madeAt]];
    const gap = 8, bw = (W - 2 * M - gap * 3) / 4;
    facts.forEach(([k, v], i) => {
      const x = M + i * (bw + gap);
      page.drawRectangle({ x, y: y - 22, width: bw, height: 34, color: C.greenTint });
      page.drawRectangle({ x, y: y - 22, width: 2.5, height: 34, color: C.green });
      page.drawText(k, { x: x + 10, y: y + 1, size: 6.5, font: bold, color: C.sage });
      page.drawText(fit(pdfSafe(v), bw - 6, bold, 9), { x: x + 10, y: y - 13, size: 9, font: bold, color: C.ink });
    });
    y -= 52;
    tableHead();
  };
  const nextHeader = () => {
    newPage();
    const lh = 20, lw = lh * LOGO_W / LOGO_H;
    page.drawImage(logo, { x: M, y: H - 18 - lh, width: lw, height: lh });
    page.drawText("KIVU RIDE", { x: M + lw + 7, y: H - 31, size: 9.5, font: bold, color: C.navy });
    right(page, fit(pdfSafe(plan.title), W / 2, font, 8), W - M, H - 31, font, 8);
    page.drawLine({ start: { x: M, y: H - 46 }, end: { x: W - M, y: H - 46 }, thickness: 0.6, color: C.line });
    y = H - 66;
    tableHead();
  };
  let zebra = false;
  const row = (r: (string | number | null)[], total = false) => {
    if (y - rowH < FOOT) { nextHeader(); zebra = false; }
    if (total) {
      page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: rowH + 2, color: C.greenTint });
      page.drawLine({ start: { x: M, y: y + rowH - 4 }, end: { x: W - M, y: y + rowH - 4 }, thickness: 1.2, color: C.green });
    } else if (zebra) page.drawRectangle({ x: M, y: y - 5, width: W - 2 * M, height: rowH, color: C.zebra, opacity: 0.85 });
    zebra = !zebra;
    const f = total ? bold : font;
    let x = M;
    r.forEach((v, i) => {
      const s = fit(fmt(v), widths[i], f);
      const color = total ? C.navy : C.ink;
      if (plan.columns[i].kind === "number") right(page, s, x + widths[i] - 4, y, f, size, color);
      else page.drawText(s, { x: x + 4, y, size, font: f, color });
      x += widths[i];
    });
    y -= total ? rowH + 4 : rowH;
  };

  firstHeader();
  if (!cells.length) row(["Nothing in this period.", ...plan.columns.slice(1).map(() => null)]);
  for (const r of cells) row(r);
  if (sums.some((s) => s != null)) row(sums.map((s, i) => (i === 0 && s == null ? "Total" : s)), true);

  // Notes.
  y -= 14;
  const noteLines = notes(meta).flatMap((n) => wrap(pdfSafe(n), font, 7.5, W - 2 * M));
  if (y - 14 - noteLines.length * 10 < FOOT) { nextHeader(); y -= 4; }
  page.drawText("Notes", { x: M, y, size: 8, font: bold, color: C.navy });
  y -= 12;
  for (const l of noteLines) { page.drawText(l, { x: M, y, size: 7.5, font, color: C.muted }); y -= 10; }

  // The footer on every page, now that the page count is known.
  const [line1, line2] = footerLines(meta.brand).map(pdfSafe);
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 50 }, end: { x: W - M, y: 50 }, thickness: 0.6, color: C.line });
    p.drawRectangle({ x: M, y: 49.4, width: 36, height: 1.8, color: C.green });
    const lh = 18, lw = lh * LOGO_W / LOGO_H;
    p.drawImage(logo, { x: M, y: 20, width: lw, height: lh });
    p.drawText(fit(line1, W - 2 * M - lw - 90, bold, 7), { x: M + lw + 8, y: 32, size: 7, font: bold, color: C.navy });
    p.drawText(fit(line2, W - 2 * M - lw - 90, font, 7), { x: M + lw + 8, y: 21, size: 7, font, color: C.muted });
    right(p, `Page ${i + 1} of ${pages.length}`, W - M, 32, bold, 7, C.navy);
    right(p, "Internal  ·  Mr. Kivu", W - M, 21, font, 6.5);
  });
  return await doc.save();
}
