import { supabase } from './supabase';
import type { Signature } from '../../supabase/functions/mail/signature';

// Mail: the person's own company mailbox, through the server function "mail"
// (supabase/functions/mail). Nothing from the mailbox is stored in the
// database or in this browser.

export interface Person { name: string; address: string }
export type FolderKind = 'inbox' | 'drafts' | 'sent' | 'archive' | 'junk' | 'trash' | 'other';
export interface Folder { path: string; name: string; kind: FolderKind; unseen: number; total: number }
export interface MailRow { uid: number; subject: string; from: Person[]; to: Person[]; date: string | null; seen: boolean; flagged: boolean; answered: boolean; files: number; preview?: string }
export interface MailList { messages: MailRow[]; total: number; page: number; more: boolean }
export interface MailFile { part: string; name: string; type: string; size: number }
export interface MailMessage extends MailRow { cc: Person[]; bcc: Person[]; replyTo: Person[]; messageId: string | null; inReplyTo: string | null; references: string[]; text: string; html: string; attachments: MailFile[] }
export interface MailAccount { id: string; address: string; signature: Signature }
export interface MailStatus { ready: boolean; domains: string[]; accounts: MailAccount[]; team: Person[] }
export interface SendFile { name: string; type: string; data: string; size: number }
export interface Draft {
  to: string; cc: string; bcc: string; subject: string;
  html: string; text: string;            // what the person wrote
  quote: string; quoteText: string;      // the email being answered or forwarded
  signed: boolean; files: SendFile[];
  draftUid?: number; draftFolder?: string; inReplyTo?: string; references?: string[]; replyTo?: { folder: string; uid: number };
}

export class MailError extends Error { constructor(message: string, readonly code?: string) { super(message); } }

/** Asks the server. "account" says which of the person's mailboxes; it only ever opens their own. */
export async function mail<T = { ok: boolean }>(action: string, body: object = {}, account?: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('mail', { body: { action, ...body, account } });
  if (error) {
    const res = (error as { context?: unknown }).context;
    const said = res instanceof Response ? await res.json().catch(() => null) as { error?: string; code?: string } | null : null;
    throw new MailError(said?.error ?? 'Mail could not be reached. Check your internet and try again.', said?.code);
  }
  return data as T;
}

export const who = (p?: Person) => (p ? p.name || p.address : '');
export const full = (p: Person) => (p.name && p.name !== p.address ? `"${p.name.replace(/"/g, '')}" <${p.address}>` : p.address);
export const line = (l: Person[]) => l.map(full).join(', ');
export const fileSize = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
export function mailDate(iso: string | null, long = false): string {
  if (!iso) return '';
  const d = new Date(iso), now = new Date();
  if (long) return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-GB', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Today, Yesterday, a weekday, then months: how the list is divided. */
export function dayGroup(iso: string | null): string {
  if (!iso) return 'No date';
  const d = new Date(iso), start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

export async function fetchFile(account: string, folder: string, uid: number, f: MailFile): Promise<Blob> {
  const b = await mail<Blob>('attachment', { folder, uid, part: f.part }, account);
  return new Blob([b], { type: 'application/octet-stream' });
}
export async function saveFile(account: string, folder: string, uid: number, f: MailFile) {
  const href = URL.createObjectURL(await fetchFile(account, folder, uid, f));
  const a = document.createElement('a');
  a.href = href; a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}
export const toSendFile = (b: Blob, name: string, type: string) => new Promise<SendFile>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok({ name, type: type || 'application/octet-stream', size: b.size, data: String(r.result).split(',')[1] ?? '' });
  r.onerror = () => no(new MailError(`${name} could not be read.`));
  r.readAsDataURL(b);
});

/** An email's HTML with everything that could act taken out: scripts, forms, redirects, event handlers. */
function cleaned(html: string): Document {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script,meta,base,link,iframe,frame,object,embed,input,button,select,textarea,noscript,title').forEach((e) => e.remove());
  d.querySelectorAll('*').forEach((e) => [...e.attributes].forEach((x) => { if (/^on/i.test(x.name)) e.removeAttribute(x.name); }));
  d.querySelectorAll('a[href],area[href]').forEach((a) => {
    if (!/^(https?:|mailto:|tel:)/i.test(a.getAttribute('href') ?? '')) a.removeAttribute('href');
    a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer');
  });
  return d;
}
const styles = (d: Document) => [...d.querySelectorAll('style')].map((s) => s.outerHTML).join('');

/**
 * The page shown in the sandboxed frame. Nothing loads from the internet
 * (senders use pictures to see who opened a mail) unless the person asks.
 */
export function safeDocument(html: string, pictures: boolean): { doc: string; blocked: boolean } {
  const d = cleaned(html);
  const blocked = !!d.querySelector('img[src^="http" i],img[srcset],[background^="http" i]') || /url\(\s*['"]?https?:/i.test(html);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${pictures ? ' https: http:' : ''}`;
  const head = styles(d); d.querySelectorAll('style').forEach((x) => x.remove());
  if (!pictures) d.querySelectorAll('img').forEach((x) => { if (!/^data:/i.test(x.getAttribute('src') ?? '')) x.style.visibility = 'hidden'; });
  return { blocked, doc: `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><style>body{font:15px/1.65 'Segoe UI',Inter,system-ui,sans-serif;color:#1f2937;background:#fff;margin:24px 28px 32px;overflow-wrap:anywhere}img{max-width:100%;height:auto}a{color:#3e6340}blockquote{margin:12px 0;padding-left:14px;border-left:2px solid #dde8da;color:#6b7280}</style>${head}</head><body>${d.body?.innerHTML ?? ''}</body></html>` };
}

const KEEP = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'A', 'BLOCKQUOTE']);
/** Only simple formatting, rebuilt piece by piece: what the writing box may hold (pasted text, reopened drafts). */
export function richText(html: string): string {
  const out = document.implementation.createHTMLDocument('').body;
  const copy = (from: Node, to: Node) => from.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) { to.appendChild(out.ownerDocument.createTextNode(n.textContent ?? '')); return; }
    if (!(n instanceof Element) && n.nodeType !== Node.ELEMENT_NODE) return;
    const e = n as Element;
    if (/^(SCRIPT|STYLE|TITLE|HEAD|TEMPLATE)$/.test(e.tagName)) return;
    const tag = /^(H[1-6]|TR|SECTION|ARTICLE|PRE)$/.test(e.tagName) ? 'DIV' : e.tagName;
    if (!KEEP.has(tag)) { copy(e, to); return; }
    const made = out.ownerDocument.createElement(tag);
    if (tag === 'A') {
      const href = e.getAttribute('href') ?? '';
      if (!/^(https?:|mailto:|tel:)/i.test(href)) { copy(e, to); return; }
      made.setAttribute('href', href);
    }
    copy(e, made); to.appendChild(made);
  });
  copy(new DOMParser().parseFromString(html, 'text/html').body, out);
  return out.innerHTML;
}
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const asHtml = (text: string) => escapeHtml(text).replace(/\r?\n/g, '<br>');
export function plainText(m: Pick<MailMessage, 'text' | 'html'>): string {
  if (m.text.trim()) return m.text.replace(/\r\n/g, '\n').trimEnd();
  const d = new DOMParser().parseFromString(m.html.replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '$&\n'), 'text/html');
  d.querySelectorAll('script,style').forEach((e) => e.remove());
  return (d.body.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const newDraft = (a: MailAccount, to = ''): Draft => ({ to, cc: '', bcc: '', subject: '', html: '', text: '', quote: '', quoteText: '', signed: a.signature.onNew, files: [] });
export function answer(kind: 'reply' | 'all' | 'forward', m: MailMessage, folder: string, a: MailAccount, files: SendFile[] = []): Draft {
  const re = (p: string) => (new RegExp(`^${p}:`, 'i').test(m.subject) ? m.subject : `${p}: ${m.subject}`);
  const text = plainText(m);
  const d = m.html ? cleaned(m.html) : null;
  const original = d ? `${styles(d)}${(d.querySelectorAll('style').forEach((x) => x.remove()), d.body.innerHTML)}` : asHtml(text);
  if (kind === 'forward') {
    const head = [['From', line(m.from)], ['Date', mailDate(m.date, true)], ['Subject', m.subject], ['To', line(m.to)]];
    return { ...newDraft(a), subject: re('Fwd'), files, quote: `<div style="color:#6b7280;padding-bottom:12px">Forwarded message<br>${head.map(([k, v]) => `<b>${k}:</b> ${escapeHtml(v)}`).join('<br>')}</div>${original}`, quoteText: `---------- Forwarded message ----------\n${head.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${text}` };
  }
  const me = a.address.toLowerCase();
  // Answering your own sent mail goes to the people you wrote to.
  const mine = m.from.some((p) => p.address.toLowerCase() === me);
  const to = mine ? m.to : m.replyTo.length ? m.replyTo : m.from;
  const cc = kind === 'all' ? [...(mine ? [] : m.to), ...m.cc].filter((p) => p.address.toLowerCase() !== me && !to.some((t) => t.address === p.address)) : [];
  const said = `On ${mailDate(m.date, true)}, ${who(m.from[0])} wrote:`;
  return {
    ...newDraft(a), to: line(to), cc: line(cc), subject: re('Re'), signed: a.signature.onReply,
    quote: `<div style="color:#6b7280;padding-bottom:8px">${escapeHtml(said)}</div><blockquote style="margin:0;padding-left:14px;border-left:2px solid #dde8da">${original}</blockquote>`,
    quoteText: `${said}\n${text.split('\n').map((l) => `> ${l}`).join('\n')}`,
    inReplyTo: m.messageId ?? undefined, references: [...m.references, ...(m.messageId ? [m.messageId] : [])], replyTo: { folder, uid: m.uid },
  };
}
/** A saved draft, back as its parts. One written in Outlook has no marked parts: all of it is the text. */
export function reopen(m: MailMessage, folder: string, files: SendFile[]): Draft {
  const d = new DOMParser().parseFromString(m.html, 'text/html');
  const part = (k: string) => d.querySelector(`[data-kivu="${k}"]`);
  const body = part('body'), quote = part('quote');
  const q = quote ? cleaned(quote.innerHTML) : null;
  return {
    to: line(m.to), cc: line(m.cc), bcc: line(m.bcc), subject: m.subject, files,
    html: richText(body ? body.innerHTML : m.html || asHtml(m.text)), text: '',
    quote: q ? styles(q) + (q.querySelectorAll('style').forEach((x) => x.remove()), q.body.innerHTML) : '', quoteText: quote ? plainText({ text: '', html: quote.innerHTML }) : '',
    signed: body ? !!part('signature') : false, draftUid: m.uid, draftFolder: folder, inReplyTo: m.inReplyTo ?? undefined, references: m.references,
  };
}
