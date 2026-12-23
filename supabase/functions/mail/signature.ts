// The Kivu Ride email signature: one design for everyone, filled with the
// person's own details. The mail function puts it under each email, and the app
// shows the same thing while editing, so what people see is what is sent.
// Email programs need tables and inline styles, hence the shape of the HTML.

export interface Signature {
  name: string; title: string; phone: string;
  showPhone: boolean; showNotice: boolean;
  onNew: boolean; onReply: boolean;       // which emails start with it
}
export const NOTICE = "This email and any attachments are confidential and intended solely for the addressee. If you received this in error, please notify the sender and delete it.";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** 0788123456 -> +250 788 123 456; anything else is left as typed. */
export function showPhone(p: string): string {
  const d = p.replace(/\D/g, "").replace(/^00/, "");
  const n = d.length === 10 && d.startsWith("0") ? `250${d.slice(1)}` : d.length === 9 && d.startsWith("7") ? `250${d}` : d;
  return /^2507\d{8}$/.test(n) ? `+250 ${n.slice(3, 6)} ${n.slice(6, 9)} ${n.slice(9)}` : p.trim();
}

/** Whatever was stored or sent, as a complete signature. */
export function asSignature(v: unknown): Signature {
  const s = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof Signature, unknown>>;
  return {
    name: line(s.name, 80), title: line(s.title, 80), phone: showPhone(line(s.phone, 40)),
    showPhone: s.showPhone !== false, showNotice: s.showNotice !== false, onNew: s.onNew !== false, onReply: s.onReply !== false,
  };
}

const F = "font-family:'Segoe UI',Arial,Helvetica,sans-serif;";
export function signatureHtml(sig: Signature, address: string, logoSrc: string): string {
  const mail = esc(address), phone = sig.showPhone && sig.phone ? esc(sig.phone) : "";
  const row = (html: string, style = "") => `<div style="${F}font-size:14px;line-height:22px;color:#17263a;${style}">${html}</div>`;
  const bar = (c: string) => `<td width="16" height="8" bgcolor="${c}" style="width:16px;height:8px;background:${c};font-size:0;line-height:0">&nbsp;</td>`;
  return `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;max-width:600px"><tr>`
    + `<td width="74" valign="top" style="width:74px;min-width:56px;padding:0 18px 0 0;vertical-align:top"><img src="${logoSrc}" width="56" height="56" alt="Kivu Ride" style="display:block;width:56px;height:56px;min-width:56px;max-width:none;border:0;border-radius:6px"></td>`
    + `<td valign="top" style="border-left:3px solid #2f8c86;padding:0 0 0 18px;vertical-align:top">`
    + `<div style="${F}font-size:18px;line-height:24px;font-weight:700;color:#17263a">${esc(sig.name)}</div>`
    + (sig.title ? `<div style="${F}font-size:13px;line-height:19px;font-weight:700;letter-spacing:.6px;color:#2f8c86">${esc(sig.title)}</div>` : "")
    + `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;margin:7px 0 9px"><tr>${bar("#17263a")}${bar("#2f8c86")}${bar("#4f7b3e")}</tr></table>`
    + `<div style="${F}font-size:13px;line-height:19px;font-style:italic;color:#6b7785;padding-bottom:9px">Kivu Ride Ltd &nbsp;&middot;&nbsp; Beyond Transport. Into the Future.</div>`
    + row(`<a href="mailto:${mail}" style="color:#17263a;text-decoration:none;font-weight:600">${mail}</a>`)
    + (phone ? row(`<a href="tel:${phone.replace(/[^+\d]/g, "")}" style="color:#17263a;text-decoration:none">${phone}</a>`) : "")
    + row(`<a href="https://kivuride.com" style="color:#17263a;text-decoration:none">kivuride.com</a> &nbsp;&middot;&nbsp; Bookings: 6023`)
    + row("Kigali, Rwanda")
    + (sig.showNotice ? `<div style="${F}font-size:10.5px;line-height:15px;color:#9aa5b1;padding-top:10px;max-width:460px">${NOTICE}</div>` : "")
    + `</td></tr></table>`;
}
export function signatureText(sig: Signature, address: string): string {
  return ["-- ", sig.name, sig.title, "Kivu Ride Ltd · Beyond Transport. Into the Future.", address, sig.showPhone ? sig.phone : "", "kivuride.com · Bookings: 6023", "Kigali, Rwanda", ...(sig.showNotice ? ["", NOTICE] : [])]
    .filter((l, i, all) => l || (sig.showNotice && i === all.length - 2)).join("\n");
}
