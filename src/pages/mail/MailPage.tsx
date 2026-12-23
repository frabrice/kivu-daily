import { FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, FolderPlus, Loader2, Lock, Mail, MailOpen, Menu, Paperclip, PenLine, Plus, RefreshCw, Reply, Search, Star, Trash2, Unplug, X } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import {
  Draft, Folder, MailAccount, MailError, MailList, MailMessage, MailRow, MailStatus, Person, answer, dayGroup, fetchFile, mail, mailDate, newDraft, reopen, toSendFile, who,
} from '../../lib/mail';
import { usePageTitle } from '../../os/workspace';
import { EmptyState } from '../../ui/kit';
import { MenuDivider, MenuItem, Popover } from '../../ui/Popover';
import Compose from './Compose';
import ConnectMail from './ConnectMail';
import Reader from './Reader';
import SignatureStudio from './SignatureStudio';
import { FOLDER_ICON, Face, Lake, folderLabel } from './parts';
import './mail.css';

// The person's own company mailboxes (server function "mail"), as a page of
// its own that fills the window. New mail is looked for every two minutes
// while the page is open and in view.
const REFRESH = 120_000, CHOSEN = 'kivu-mail-account';
const remembered = () => { try { return localStorage.getItem(CHOSEN); } catch { return null; } };

export default function MailPage() {
  usePageTitle('Mail');
  const { viewing } = useAuth();
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<string | null>(remembered);
  const [connect, setConnect] = useState<'more' | 'again' | null>(null);
  const [greet, setGreet] = useState(false);
  const load = useCallback(async () => {
    setError('');
    try { setStatus(await mail<MailStatus>('status')); } catch (e) { setError((e as MailError).message); }
  }, []);
  useEffect(() => { if (!viewing) void load(); }, [load, viewing]);
  const choose = (id: string) => { setChosen(id); try { localStorage.setItem(CHOSEN, id); } catch { /* blocked */ } };
  const reconnect = useCallback(() => setConnect('again'), []);

  const middle = (x: JSX.Element) => <div className="flex-1 flex items-center justify-center bg-surface-2">{x}</div>;
  if (viewing) return middle(<EmptyState icon={Lock} title={`${viewing.name}'s mail is private`} body="Only they can open their mailbox. Close their dashboard to see your own mail." />);
  if (error) return middle(<EmptyState icon={Mail} title="Mail could not be opened" body={error} action={<button className="btn-secondary" onClick={() => void load()}>Try again</button>} />);
  if (!status) return middle(<Loader2 size={22} className="animate-spin text-fg-subtle" aria-label="Opening Mail" />);
  if (!status.ready) return middle(<EmptyState icon={Mail} title="Mail is not set up yet" body="IT still has to finish the set-up. Your mail keeps working in Outlook." />);
  const account = status.accounts.find((a) => a.id === chosen) ?? status.accounts[0];
  if (!account || connect) {
    return <ConnectMail domain={status.domains[0]} address={connect === 'again' ? account?.address : undefined} reason={!account ? 'first' : connect ?? 'first'} onCancel={account ? () => setConnect(null) : undefined}
      onDone={(id, fresh) => { choose(id); void load().then(() => { setConnect(null); setGreet(fresh); }); }} />;
  }
  return <Mailbox key={account.id} account={account} status={status} greet={greet} onGreeted={() => setGreet(false)} onChoose={choose} onAdd={() => setConnect('more')} onChanged={load} onReconnect={reconnect} />;
}

type Show = 'all' | 'unread' | 'starred';
function Mailbox({ account, status, greet, onGreeted, onChoose, onAdd, onChanged, onReconnect }: { account: MailAccount; status: MailStatus; greet: boolean; onGreeted: () => void; onChoose: (id: string) => void; onAdd: () => void; onChanged: () => Promise<void>; onReconnect: () => void }) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folder, setFolder] = useState('INBOX');
  const [list, setList] = useState<MailList | null>(null);
  const [page, setPage] = useState(0);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [open, setOpen] = useState<MailMessage | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [compose, setCompose] = useState<{ key: number; draft: Draft } | null>(null);
  const [studio, setStudio] = useState(greet);
  const [side, setSide] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ text: string; yes: string; run: () => void } | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const turn = useRef(0), reading = useRef(0), seen = useRef(new Map<string, Person>());
  const ask = useCallback(<T = { ok: boolean }>(action: string, body: object = {}) => mail<T>(action, body, account.id), [account.id]);

  const failed = useCallback((e: unknown) => {
    if ((e as MailError).code === 'MAIL_AUTH') onReconnect(); else setError((e as Error).message);
  }, [onReconnect]);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const r = await ask<{ folders: Folder[]; list: MailList }>('open', { folder, page, search, unread: show === 'unread', starred: show === 'starred' });
      if (mine !== turn.current) return;  // another folder or search was chosen meanwhile
      r.list.messages.forEach((m) => [...m.from, ...m.to].forEach((p) => { if (p.address) seen.current.set(p.address.toLowerCase(), p); }));
      setFolders(r.folders); setList(r.list); setError('');
    } catch (e) { if (mine === turn.current) failed(e); }
    if (mine === turn.current) setBusy(false);
  }, [ask, folder, page, search, show, failed]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH);
    return () => window.clearInterval(id);
  }, [load]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 4500); return () => clearTimeout(t); }, [note]);

  const known = useMemo(() => {
    const all = new Map(status.team.map((p) => [p.address, p]));
    if (compose) seen.current.forEach((p, k) => { if (!all.has(k)) all.set(k, p); });
    return [...all.values()];
  }, [status.team, compose]);
  const here = folders.find((f) => f.path === folder);
  const write = (draft: Draft) => { if (compose) { setNote('Finish or close the email you are writing first.'); return; } setCompose({ key: Date.now(), draft }); };
  const go = (path: string) => {
    setSide(false);
    if (path === folder && !search && show === 'all' && !page) { setOpen(null); void load(); return; }
    reading.current++; setFolder(path); setPage(0); setSearch(''); setTyped(''); setShow('all'); setOpen(null); setOpening(null); setList(null);
  };
  const find = (e: FormEvent) => { e.preventDefault(); setPage(0); setOpen(null); setSearch(typed.trim()); };
  const patch = (uid: number, p: Partial<MailRow>) => {
    setList((l) => l && { ...l, messages: l.messages.map((m) => (m.uid === uid ? { ...m, ...p } : m)) });
    setOpen((o) => (o && o.uid === uid ? { ...o, ...p } : o));
  };
  const count = (by: number) => setFolders((l) => l.map((f) => (f.path === folder ? { ...f, unseen: Math.max(0, f.unseen + by) } : f)));
  const filesOf = (m: MailMessage) => Promise.all(m.attachments.map(async (f) => toSendFile(await fetchFile(account.id, folder, m.uid, f), f.name, f.type)));

  const read = async (m: MailRow) => {
    const mine = ++reading.current;
    setOpening(m.uid); setError('');
    try {
      const got = await ask<MailMessage>('read', { folder, uid: m.uid });
      if (mine !== reading.current) return;
      if (!m.seen) { patch(m.uid, { seen: true }); count(-1); }
      if (here?.kind === 'drafts') { const files = await filesOf(got); if (mine === reading.current) write(reopen(got, folder, files)); } else setOpen(got);
    } catch (e) { if (mine === reading.current) failed(e); }
    if (mine === reading.current) setOpening(null);
  };
  const flag = async (m: MailRow, what: 'seen' | 'flagged', on: boolean) => {
    patch(m.uid, { [what]: on }); if (what === 'seen') count(on ? -1 : 1);
    try { await ask('flag', { folder, uids: [m.uid], flag: what, on }); } catch (e) { patch(m.uid, { [what]: !on }); if (what === 'seen') count(on ? 1 : -1); failed(e); }
  };
  const take = async (m: MailRow, action: 'move' | 'delete', extra: object, said: string) => {
    setBusy(true); setError(''); setConfirm(null);
    try { await ask(action, { folder, uids: [m.uid], ...extra }); if (open?.uid === m.uid) setOpen(null); setNote(said); } catch (e) { failed(e); }
    await load();
  };
  const remove = (m: MailRow) => {
    if (here?.kind !== 'trash') { void take(m, 'delete', {}, 'Moved to Trash.'); return; }
    setConfirm({ text: 'Delete this email for ever? It cannot be brought back.', yes: 'Delete for ever', run: () => void take(m, 'delete', { forever: true }, 'Deleted for ever.') });
  };
  const addFolder = async (e: FormEvent) => {
    e.preventDefault();
    const name = naming?.trim(); setNaming(null);
    if (!name) return;
    try { await ask('folder', { name }); setNote(`Folder "${name}" added.`); await load(); } catch (x) { failed(x); }
  };
  const reply = async (kind: 'reply' | 'all' | 'forward') => {
    if (!open) return;
    setError(''); setBusy(true);
    try { write(answer(kind, open, folder, account, kind === 'forward' ? await filesOf(open) : [])); } catch (e) { failed(e); }
    setBusy(false);
  };
  const unseen = folders.find((f) => f.kind === 'inbox')?.unseen ?? 0;
  const mineSent = here?.kind === 'sent' || here?.kind === 'drafts';
  let day = '';

  const sidebar = (
    <div className="ml-side relative h-full flex flex-col text-white overflow-hidden">
      <div className="p-3 pt-4"><button onClick={() => { setSide(false); write(newDraft(account)); }} className="w-full h-11 rounded-xl bg-[#517a4f] hover:brightness-110 text-ui font-semibold inline-flex items-center justify-center gap-2 transition active:scale-[.98]"><PenLine size={16} /> New email</button></div>
      <nav aria-label="Mail folders" className="flex-1 min-h-0 overflow-y-auto px-3 space-y-0.5 pb-3">
        {folders.map((f, i) => { const Icon = FOLDER_ICON[f.kind], n = f.kind === 'drafts' ? f.total : f.kind === 'trash' || f.kind === 'sent' ? 0 : f.unseen; return (
          <Fragment key={f.path}>
            {f.kind === 'other' && folders[i - 1]?.kind !== 'other' && <p className="px-3 pt-4 pb-1 text-small text-white/50">Folders</p>}
            <button onClick={() => go(f.path)} aria-current={f.path === folder ? 'page' : undefined} className="ml-item w-full h-9 px-3 rounded-lg flex items-center gap-3 text-ui transition-colors"><Icon size={16} className="shrink-0" /><span className="flex-1 text-left truncate">{folderLabel(f)}</span>{n > 0 && <span className={`text-small tabular-nums ${f.kind === 'inbox' ? 'min-w-5 h-5 px-1.5 rounded-full bg-[#9dcb99] text-[#14233a] font-semibold inline-flex items-center justify-center' : 'text-white/60'}`}>{n}</span>}</button>
          </Fragment>); })}
        {folders.length > 0 && (naming === null ? <button onClick={() => setNaming('')} className="ml-item w-full h-9 px-3 rounded-lg flex items-center gap-3 text-body"><FolderPlus size={15} /> New folder</button>
          : <form onSubmit={(e) => void addFolder(e)}><input autoFocus value={naming} maxLength={60} onChange={(e) => setNaming(e.target.value)} onBlur={() => { if (!naming.trim()) setNaming(null); }} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} placeholder="Folder name, then Enter" aria-label="Folder name" className="w-full h-9 px-3 rounded-lg bg-white/10 text-body text-white placeholder:text-white/50 outline-none focus:ring-2 focus:ring-[#9dcb99]" /></form>)}
      </nav>
      <Popover placement="top-start" width={270} trigger={
        <button className="relative m-3 p-2 rounded-xl bg-white/[.07] hover:bg-white/[.12] flex items-center gap-2.5 text-left transition-colors" aria-label="Mailbox and signature">
          <Face p={{ name: account.signature.name, address: account.address }} size={32} /><span className="flex-1 min-w-0"><span className="block text-body font-semibold truncate">{account.signature.name || account.address}</span><span className="block text-caption text-white/60 truncate">{account.address}</span></span><ChevronsUpDown size={14} className="text-white/60" /></button>}>
        {(close) => <div className="py-1">
          {status.accounts.map((a) => <MenuItem key={a.id} icon={a.id === account.id ? Check : Mail} label={a.address} onClick={() => { close(); if (a.id === account.id) return; if (compose) { setNote('Finish or close the email you are writing first.'); return; } onChoose(a.id); }} />)}
          <MenuItem icon={Plus} label="Add another mailbox" onClick={() => { close(); if (compose) setNote('Finish or close the email you are writing first.'); else onAdd(); }} />
          <MenuDivider />
          <MenuItem icon={PenLine} label="Signature" onClick={() => { close(); setStudio(true); }} />
          <MenuItem icon={Unplug} danger label="Disconnect this mailbox" onClick={() => { close(); setConfirm({ text: `Disconnect ${account.address}? Your emails stay in the mailbox and in Outlook.`, yes: 'Disconnect', run: () => { setConfirm(null); void ask('disconnect').then(onChanged).catch(failed); } }); }} />
        </div>}
      </Popover>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex bg-surface-2 relative">
      <aside className="hidden md:block w-[216px] xl:w-[232px] shrink-0">{sidebar}</aside>
      {side && <div className="md:hidden fixed inset-0 z-[53]"><div className="absolute inset-0 bg-black/40" onClick={() => setSide(false)} /><div className="relative w-[272px] h-full animate-slide-in-left">{sidebar}</div></div>}

      <section aria-label="Messages" className={`${open ? 'hidden lg:flex' : 'flex'} flex-col min-w-0 min-h-0 flex-1 lg:flex-none lg:w-[372px] xl:w-[400px] border-r border-line-muted`}>
        <header className="px-4 pt-3 pb-2 shrink-0">
          <div className="flex items-center gap-2 h-9">
            <button className="md:hidden p-1.5 -ml-1.5 rounded-lg hover:bg-hover" onClick={() => setSide(true)} aria-label="Folders"><Menu size={19} /></button>
            <h1 className="text-[20px] font-semibold tracking-tight truncate">{here ? folderLabel(here) : 'Inbox'}</h1>
            <span className="flex-1" />
            <button className="p-2 rounded-lg text-fg-muted hover:text-fg hover:bg-hover" onClick={() => void load()} aria-label="Refresh" title="Refresh"><RefreshCw size={15} className={busy ? 'animate-spin' : ''} /></button>
            <button className="md:hidden btn-primary !h-9" onClick={() => write(newDraft(account))}><PenLine size={14} /> New</button>
          </div>
          <form onSubmit={find} className="relative mt-2"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input className="input !h-10 !pl-9 !rounded-xl" value={typed} onChange={(e) => { setTyped(e.target.value); if (!e.target.value && search) { setPage(0); setSearch(''); } }} placeholder="Search, then press Enter" aria-label="Search mail" type="search" /></form>
          <div className="flex gap-1 mt-2" role="group" aria-label="Show">{([['all', 'All'], ['unread', 'Unread'], ['starred', 'Starred']] as const).map(([k, t]) => <button key={k} aria-pressed={show === k} onClick={() => { setPage(0); setShow(k); }} className={`h-7 px-3 rounded-full text-small transition-colors ${show === k ? 'bg-navy text-white dark:bg-accent dark:text-fg-onaccent font-semibold' : 'text-fg-muted hover:bg-hover'}`}>{t}</button>)}</div>
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto pb-4">
          {!list ? (busy ? <div className="px-4 py-3 space-y-5">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="flex gap-3"><div className="w-[38px] h-[38px] rounded-full skeleton" /><div className="flex-1 space-y-2 pt-1"><div className="h-3 w-1/2 skeleton rounded" /><div className="h-3 skeleton rounded" /></div></div>)}</div> : null)
            : !list.messages.length ? <EmptyState icon={MailOpen} title={search ? 'Nothing found' : show === 'unread' ? 'You have read everything' : show === 'starred' ? 'No starred emails' : 'No email here'} body={search ? 'Try a name, an address or a word from the email.' : undefined} />
              : <ul>{list.messages.map((m) => { const g = dayGroup(m.date), head = g !== day; day = g; return (
                <Fragment key={m.uid}>{head && <li className="px-4 pt-4 pb-1 text-small font-semibold text-fg-muted">{g}</li>}
                  <Row m={m} mine={mineSent} active={open?.uid === m.uid} opening={opening === m.uid} onOpen={() => void read(m)} onStar={() => void flag(m, 'flagged', !m.flagged)} onSeen={() => void flag(m, 'seen', !m.seen)} onDelete={() => remove(m)} /></Fragment>); })}</ul>}
          {list && (page > 0 || list.more) && <div className="flex items-center justify-between px-4 pt-3 text-small">
            <button className="btn-secondary" disabled={!page || busy} onClick={() => { setPage(page - 1); setOpen(null); }}>Newer</button><span className="text-fg-muted">Page {page + 1}</span>
            <button className="btn-secondary" disabled={!list.more || busy} onClick={() => { setPage(page + 1); setOpen(null); }}>Older</button></div>}
        </div>
      </section>

      <section aria-label="Email" className={`${open ? 'flex' : 'hidden lg:flex'} flex-1 min-w-0 min-h-0 flex-col`}>
        {open ? <Reader key={`${folder}:${open.uid}`} m={open} account={account.id} folder={folder} folders={folders} busy={busy} onBack={() => setOpen(null)} onReply={(k) => void reply(k)} onUnread={() => { void flag(open, 'seen', false); setOpen(null); }}
          onStar={() => void flag(open, 'flagged', !open.flagged)} onMove={(f) => void take(open, 'move', { to: f.path }, `Moved to ${folderLabel(f)}.`)} onDelete={() => remove(open)} onError={failed} />
          : <Quiet name={account.signature.name} unseen={unseen} opening={opening !== null} ready={folders.length > 0} />}
      </section>

      <div className="absolute left-1/2 -translate-x-1/2 bottom-5 z-[56] flex flex-col items-center gap-2 pointer-events-none [&>*]:pointer-events-auto w-max max-w-[calc(100%-2rem)]">
        {error && <p role="alert" className="ml-in flex items-center gap-3 rounded-2xl bg-danger text-white pl-4 pr-2 py-2 text-body shadow-overlay"><span>{error}</span><button onClick={() => setError('')} aria-label="Close" className="p-1 rounded-lg hover:bg-white/20"><X size={14} /></button></p>}
        {note && <p role="status" className="ml-in rounded-2xl bg-navy text-white dark:bg-surface-3 px-4 py-2.5 text-body shadow-overlay">{note}</p>}
        {confirm && <div role="alertdialog" aria-label={confirm.text} className="ml-in flex flex-wrap items-center gap-3 rounded-2xl bg-surface-3 border border-line px-4 py-3 text-body shadow-overlay"><span className="font-medium">{confirm.text}</span>
          <span className="flex gap-2"><button className="btn-ghost" onClick={() => setConfirm(null)}>Cancel</button><button autoFocus className="btn-danger" onClick={confirm.run}>{confirm.yes}</button></span></div>}
      </div>
      {compose && <Compose key={compose.key} start={compose.draft} account={account} known={known} onSignature={() => setStudio(true)} onClose={(said, changed) => { setCompose(null); setNote(said); if (changed) void load(); }} />}
      {studio && <SignatureStudio account={account} first={greet} onClose={() => { setStudio(false); onGreeted(); }} onSaved={async () => { await onChanged(); setNote('Signature saved.'); }} />}
    </div>
  );
}

function Row({ m, mine, active, opening, onOpen, onStar, onSeen, onDelete }: { m: MailRow; mine: boolean; active: boolean; opening: boolean; onOpen: () => void; onStar: () => void; onSeen: () => void; onDelete: () => void }) {
  const people = mine ? m.to.map(who).join(', ') || 'No one yet' : who(m.from[0]) || 'Unknown sender';
  const act = 'p-1.5 rounded-lg text-fg-muted hover:text-fg hover:bg-surface-2';
  return (
    <li className={`group relative mx-2 rounded-xl transition-colors ${active ? 'bg-accent/15' : 'hover:bg-hover'}`}>
      <button onClick={onOpen} aria-current={active || undefined} className="w-full text-left flex gap-3 px-2.5 py-2.5">
        <span className="relative shrink-0"><Face p={mine ? m.to[0] : m.from[0]} />{!m.seen && <span className="absolute -left-0.5 -top-0.5 w-3 h-3 rounded-full bg-accent ring-2 ring-surface-2"><span className="sr-only">Unread</span></span>}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline gap-2"><span className={`flex-1 truncate text-ui ${m.seen ? 'text-fg' : 'font-bold'}`}>{people}</span>
            {opening ? <Loader2 size={13} className="animate-spin text-fg-subtle self-center" /> : <span className={`text-caption shrink-0 ${m.seen ? 'text-fg-muted' : 'text-accent-fg font-semibold'}`}>{mailDate(m.date)}</span>}</span>
          <span className="flex items-center gap-1.5">{m.answered && <Reply size={12} className="shrink-0 text-fg-subtle" aria-label="Answered" />}<span className={`flex-1 truncate text-body ${m.seen ? '' : 'font-semibold'}`}>{m.subject || '(no subject)'}</span>{m.files > 0 && <Paperclip size={12} className="shrink-0 text-fg-subtle" aria-label="Has files" />}{m.flagged && <Star size={12} className="shrink-0 fill-[#e3a33b] text-[#e3a33b]" aria-label="Starred" />}</span>
          <span className="block truncate text-small text-fg-muted">{m.preview || '\u00a0'}</span>
        </span>
      </button>
      <span className="absolute right-1.5 bottom-1.5 hidden md:flex rounded-lg bg-surface-3 border border-line shadow-raised opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity">
        <button className={act} onClick={onStar} aria-label={m.flagged ? 'Remove star' : 'Star'} title={m.flagged ? 'Remove star' : 'Star'}><Star size={14} className={m.flagged ? 'fill-[#e3a33b] text-[#e3a33b]' : ''} /></button>
        <button className={act} onClick={onSeen} aria-label={m.seen ? 'Mark as unread' : 'Mark as read'} title={m.seen ? 'Mark as unread' : 'Mark as read'}>{m.seen ? <Mail size={14} /> : <MailOpen size={14} />}</button>
        <button className={act} onClick={onDelete} aria-label="Delete" title="Delete"><Trash2 size={14} /></button>
      </span>
    </li>
  );
}

/** Nothing open: the lake, a greeting and what is waiting. */
function Quiet({ name, unseen, opening, ready }: { name: string; unseen: number; opening: boolean; ready: boolean }) {
  const h = new Date().getHours();
  // Names are written "NIYIGENA Fabrice": the given name is the last word.
  const first = /—|Administration/.test(name) ? '' : name.trim().split(/\s+/).slice(-1)[0];
  return (
    <div className="relative flex-1 overflow-hidden flex flex-col items-center justify-center text-center px-8 pb-28">
      {opening ? <Loader2 size={24} className="animate-spin text-fg-subtle" aria-label="Opening" /> : <>
        <p className="text-[30px] leading-tight font-semibold tracking-tight text-balance">{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}{first && `, ${first}`}</p>
        {ready && <p className="mt-2 text-title text-fg-muted">{unseen ? `${unseen} unread ${unseen === 1 ? 'email is' : 'emails are'} waiting in your inbox.` : 'Your inbox is read. Nothing is waiting.'}</p>}</>}
      <Lake className="absolute inset-x-0 bottom-0 w-full h-48 dark:brightness-[2.2]" />
    </div>
  );
}
