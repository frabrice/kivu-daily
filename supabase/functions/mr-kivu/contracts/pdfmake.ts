// @ts-nocheck: pdfmake's browser build has no types for this path.
// What src/lib/newsletterPdf.ts gives the document makers in the browser:
// pdfmake with a font, and the logo. Loaded only when a document is made.
import { AFM, LOGO_ON_WHITE } from "./fonts.ts";

let ready = null;
export async function getPdfMake() {
  if (ready) return ready;
  const m = await import("npm:pdfmake@0.2.20/build/pdfmake.min.js");
  const pdfMake = m.default ?? m;
  pdfMake.vfs = AFM;
  pdfMake.fonts = { Roboto: { normal: "Helvetica", bold: "Helvetica-Bold", italics: "Helvetica-Oblique", bolditalics: "Helvetica-BoldOblique" } };
  // Not compressed: a few more KB, a good part less computing.
  return (ready = { createPdf: (doc) => pdfMake.createPdf({ ...doc, compress: false }) });
}
export const getLogoDataUrl = () => Promise.resolve(LOGO_ON_WHITE);
