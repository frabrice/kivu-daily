import ExcelJS from "npm:exceljs@4.4.0";
import { PDFDocument, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import type { Plan } from "./files.ts";

// Draws a planned file (files.ts) as Excel or PDF, in Kivu Ride's colours.
// Only the planned columns and rows reach here.

export type Cells = (string | number | null)[][];
export type Meta = { madeFor: string; madeAt: string; leftOut: string[]; capped: boolean };

const GREEN = "517A4F", GREEN_LIGHT = "EDF3EC";
const subtitle = (plan: Plan, meta: Meta, rows: number) => [
  plan.from ? (plan.from === plan.to ? plan.from : `${plan.from} to ${plan.to}`) : null,
  `${rows.toLocaleString("en-US")} ${rows === 1 ? "row" : "rows"}${meta.capped ? " (the first 5,000)" : ""}`,
  `made for ${meta.madeFor} on ${meta.madeAt}`,
].filter(Boolean).join(" · ");
const footnote = (meta: Meta) => [
  "Kivu Ride · Kivu Daily · made by Mr. Kivu from live data. For internal use only.",
  meta.leftOut.length ? `Left out because this person cannot see driver money: ${meta.leftOut.join(", ")}.` : null,
].filter(Boolean) as string[];

export async function renderXlsx(plan: Plan, cells: Cells, sums: (number | null)[], meta: Meta): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Mr. Kivu (Kivu Daily)";
  wb.created = new Date();
  const ws = wb.addWorksheet(plan.dataset.label.slice(0, 31), { views: [{ state: "frozen", ySplit: 4 }] });
  const n = plan.columns.length;
  ws.columns = plan.columns.map((c) => ({ width: c.width ?? 14 }));

  ws.mergeCells(1, 1, 1, Math.max(n, 1));
  const t = ws.getCell(1, 1);
  t.value = `Kivu Ride · ${plan.title}`;
  t.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  t.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${GREEN}` } };
  ws.getRow(1).height = 24;
  ws.mergeCells(2, 1, 2, Math.max(n, 1));
  ws.getCell(2, 1).value = subtitle(plan, meta, cells.length);
  ws.getCell(2, 1).font = { size: 9, color: { argb: "FF555555" } };

  const head = ws.getRow(4);
  plan.columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.label;
    cell.font = { bold: true, color: { argb: `FF${GREEN}` } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${GREEN_LIGHT}` } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  for (const r of cells) {
    const row = ws.addRow(r.map((v) => v ?? ""));
    plan.columns.forEach((c, i) => { if (c.kind === "number") row.getCell(i + 1).numFmt = "#,##0"; });
  }
  if (sums.some((s) => s != null)) {
    const row = ws.addRow(sums.map((s, i) => (i === 0 && s == null ? "Total" : s ?? "")));
    row.font = { bold: true };
    plan.columns.forEach((c, i) => { if (c.kind === "number") row.getCell(i + 1).numFmt = "#,##0"; });
  }
  if (cells.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: n } };
  ws.addRow([]);
  for (const line of footnote(meta)) ws.addRow([line]).getCell(1).font = { size: 8, italic: true, color: { argb: "FF777777" } };
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// pdf-lib's standard fonts speak WinAnsi only: fold everything else.
const MAP: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "·": "·", "•": "-", "→": "->" };
export const pdfSafe = (s: string) =>
  s.replace(/[‘’“”–—…•→]/g, (c) => MAP[c] ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function renderPdf(plan: Plan, cells: Cells, sums: (number | null)[], meta: Meta): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Kivu Ride - ${pdfSafe(plan.title)}`);
  doc.setAuthor("Mr. Kivu (Kivu Daily)");
  doc.setProducer("Kivu Daily");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const wide = plan.columns.length > 5;
  const [W, H] = wide ? [841.89, 595.28] : [595.28, 841.89];
  const M = 32, size = 8, lineH = 12;
  const green = rgb(0x51 / 255, 0x7a / 255, 0x4f / 255), greenLight = rgb(0xed / 255, 0xf3 / 255, 0xec / 255), grey = rgb(0.4, 0.4, 0.4);

  const totalW = plan.columns.reduce((s, c) => s + (c.width ?? 14), 0);
  const widths = plan.columns.map((c) => ((c.width ?? 14) / totalW) * (W - 2 * M));
  const fmt = (v: string | number | null) => (v == null ? "" : typeof v === "number" ? v.toLocaleString("en-US") : pdfSafe(v));
  const fit = (s: string, w: number, f = font) => {
    if (f.widthOfTextAtSize(s, size) <= w - 6) return s;
    let t = s;
    while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > w - 6) t = t.slice(0, -1);
    return `${t}...`;
  };

  let page = doc.addPage([W, H]);
  let y = H - M;
  let pageNo = 1;
  const header = (first: boolean) => {
    if (first) {
      page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: green });
      page.drawText("Kivu Ride", { x: M, y: H - 30, size: 16, font: bold, color: rgb(1, 1, 1) });
      page.drawText(fit(pdfSafe(plan.title), W - 2 * M - 120, bold), { x: M, y: H - 50, size: 11, font: bold, color: rgb(1, 1, 1) });
      page.drawText("Kivu Daily", { x: W - M - bold.widthOfTextAtSize("Kivu Daily", 10), y: H - 30, size: 10, font: bold, color: rgb(1, 1, 1) });
      y = H - 80;
      page.drawText(pdfSafe(subtitle(plan, meta, cells.length)), { x: M, y, size: 8, font, color: grey });
      y -= 18;
    } else y = H - M;
    page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: lineH + 4, color: greenLight });
    let x = M;
    plan.columns.forEach((c, i) => { page.drawText(fit(pdfSafe(c.label), widths[i], bold), { x: x + 3, y, size, font: bold, color: green }); x += widths[i]; });
    y -= lineH + 4;
  };
  const footer = () => page.drawText(`Page ${pageNo}`, { x: W - M - 30, y: 16, size: 7, font, color: grey });
  const row = (r: (string | number | null)[], f = font) => {
    if (y < M + 24) { footer(); page = doc.addPage([W, H]); pageNo += 1; header(false); }
    let x = M;
    r.forEach((v, i) => {
      const s = fit(fmt(v), widths[i], f);
      const right = plan.columns[i].kind === "number";
      const tx = right ? x + widths[i] - 3 - f.widthOfTextAtSize(s, size) : x + 3;
      page.drawText(s, { x: tx, y, size, font: f });
      x += widths[i];
    });
    page.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.3, color: rgb(0.88, 0.88, 0.88) });
    y -= lineH;
  };

  header(true);
  if (!cells.length) row(["Nothing in this period.", ...plan.columns.slice(1).map(() => null)]);
  for (const r of cells) row(r);
  if (sums.some((s) => s != null)) row(sums.map((s, i) => (i === 0 && s == null ? "Total" : s)), bold);
  y -= 8;
  for (const line of footnote(meta)) {
    if (y < M + 24) { footer(); page = doc.addPage([W, H]); pageNo += 1; y = H - M; }
    page.drawText(fit(pdfSafe(line), W - 2 * M + 6), { x: M, y, size: 7, font, color: grey });
    y -= 10;
  }
  footer();
  return await doc.save();
}
