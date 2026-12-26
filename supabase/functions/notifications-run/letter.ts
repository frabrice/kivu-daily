// A letter from Kivu Ride to someone outside. Not the Kivu Daily email frame.
const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function letterHtml(title: string, body: string): string {
  const parts = body.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px">${safe(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title)}</title></head><body style="margin:0;background:#eef1f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:14px;font-family:'Segoe UI',Arial,sans-serif;color:#1f2937">
<tr><td style="padding:22px 28px;border-bottom:1px solid #e5e7eb"><img src="https://kivu-daily.vercel.app/kivu-ride-logo.png" width="40" height="40" alt="" style="vertical-align:middle;border:0"><span style="display:inline-block;vertical-align:middle;margin-left:12px"><b style="font-size:17px">Kivu Ride</b><br><span style="font-size:13px;color:#6b7280">Beyond Transport, Into the Future</span></span></td></tr>
<tr><td style="padding:26px 28px 12px;font-size:16px;line-height:1.6">${parts}</td></tr>
<tr><td style="padding:14px 28px 24px;font-size:13px;color:#6b7280">Kivu Ride Ltd, Norrsken Kigali House, Kiyovu, Nyarugenge. To stop these messages, reply to this email and say so.</td></tr></table></td></tr></table></body></html>`;
}
