import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock, Download, Layers, Link2, Maximize2, MessageSquareQuote, Play, Presentation as PresentationIcon, Search, Target, AlertTriangle, Users2, X, Lock, Languages, Mic } from 'lucide-react';
import { Box, EmptyState, Label, PageHeader } from '../../ui/kit';
import { supabase } from '../../lib/supabase';

// Growth → Presentations. The sales presentations, built by
// scripts/presentations/build.mjs into public/presentations/: each one is a page
// of slides (played here, inline or full screen), a PDF and a picture per slide.
// The words live in scripts/presentations/decks-1.mjs to decks-3.mjs.
// The team's own presentations are not on the site: the list and the files come
// from the private team-presentations bucket, and the database only gives each
// person the ones they can open. A twin in Kinyarwanda says which one it is `of`.

interface Slide { name: string; say: string; text: string }
interface Deck {
  id: string; title: string; audience: string; group: string; description: string; goal: string; minutes: number; keywords: string; color: string;
  file: string; size: number; check: string | null; slides: Slide[];
  by?: string | null; of?: string | null; version?: string; team?: boolean;
}
interface Manifest { version: string; presentations: Deck[] }

const BASE = `${import.meta.env.BASE_URL}presentations/`;
const TEAM = 'team-presentations';
const store = () => supabase.storage.from(TEAM);
// A team presentation, fetched once with this person's own access and played from memory.
const pages = new Map<string, Promise<string>>();
const teamPage = (d: Deck) => {
  const k = `${d.id}@${d.version}`;
  if (!pages.has(k)) pages.set(k, (async () => {
    const { data, error } = await store().download(`${d.id}/index.html`, { cacheNonce: d.version });
    if (error || !data) { pages.delete(k); throw error ?? new Error('empty'); }
    const html = (await data.text()).split('{{SITE}}/').join(new URL(BASE, window.location.origin).href);
    return URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  })());
  return pages.get(k)!;
};
const NEXT = ['ArrowRight', 'ArrowDown', 'PageDown', ' '];
const PREV = ['ArrowLeft', 'ArrowUp', 'PageUp'];
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'");

/** The slides, live. The page owns the slide number; the frame shows it and passes on keys and clicks. */
function Player({ deck, version, n, full, onStep, onKey, onMove }: {
  deck: Deck; version: string; n: number; full?: boolean; onStep: (d: number) => void; onKey: (k: string) => void; onMove?: () => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const cb = useRef({ onStep, onKey, onMove });
  cb.current = { onStep, onKey, onMove };
  const go = useCallback(() => ref.current?.contentWindow?.postMessage({ kind: 'kd-deck-go', n }, window.location.origin), [n]);
  useEffect(go, [go]);
  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== ref.current?.contentWindow || e.data?.kind !== 'kd-deck') return;
      if (e.data.type === 'step') cb.current.onStep(e.data.d);
      else if (e.data.type === 'key') cb.current.onKey(e.data.key);
      else if (e.data.type === 'move') cb.current.onMove?.();
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, []);
  // The address must not change with the slide, or the frame would load again.
  const [src, setSrc] = useState(deck.team ? null : `${BASE}${deck.id}/index.html?v=${encodeURIComponent(version)}${full ? '&full' : ''}#${n + 1}`);
  const [failed, setFailed] = useState(false);
  const first = useRef(n);
  useEffect(() => {
    if (!deck.team) return;
    let gone = false;
    teamPage(deck).then((u) => { if (!gone) setSrc(`${u}#${first.current + 1}${full ? '&full' : ''}`); }, () => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [deck, full]);
  if (failed) return <div className="h-full flex items-center justify-center text-white text-body p-6 text-center">This presentation could not be opened. Check your internet connection, then open the page again.</div>;
  if (!src) return <div className="h-full skeleton" />;
  return <iframe ref={ref} src={src} title={deck.title} onLoad={() => { go(); if (full) ref.current?.contentWindow?.focus(); }} className="block w-full h-full border-0" allow="fullscreen" />;
}

/** The whole screen of the computer, with controls that hide while you talk. */
function FullScreen({ deck, version, n, step, go, onClose, host }: { deck: Deck; version: string; n: number; step: (d: number) => void; go: (n: number) => void; onClose: () => void; host: HTMLElement }) {
  const [bar, setBar] = useState(true);
  const timer = useRef(0);
  const wake = useCallback(() => { setBar(true); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setBar(false), 2500); }, []);
  useEffect(() => { wake(); return () => window.clearTimeout(timer.current); }, [wake]);
  // Keep the screen from going to sleep while a slide stays on.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null; let gone = false;
    navigator.wakeLock?.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => { /* not allowed here */ });
    return () => { gone = true; lock?.release().catch(() => { /* already released */ }); };
  }, []);
  const last = deck.slides.length - 1;
  const b = 'h-10 w-10 inline-flex items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-30';
  return createPortal(
    <div className="absolute inset-0 bg-black" role="dialog" aria-label={`${deck.title}, full screen`} onMouseMove={wake}>
      <Player deck={deck} version={version} n={n} full onStep={step} onMove={wake} onKey={(k) => (k === 'Escape' || k === 'f' || k === 'F' ? onClose() : k === 'Home' ? go(0) : k === 'End' ? go(last) : step(PREV.includes(k) ? -1 : 1))} />
      <div className={`absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-black/80 border border-white/20 px-2 py-1.5 transition-opacity focus-within:opacity-100 ${bar ? 'opacity-100' : 'opacity-0'}`}>
        <button className={b} onClick={() => step(-1)} disabled={n === 0} aria-label="Previous slide"><ChevronLeft size={20} /></button>
        <span className="text-body text-white tabular-nums min-w-[64px] text-center" aria-live="polite">{n + 1} of {last + 1}</span>
        <button className={b} onClick={() => step(1)} disabled={n === last} aria-label="Next slide"><ChevronRight size={20} /></button>
        <button className={b} onClick={onClose} aria-label="Leave full screen"><X size={18} /></button>
      </div>
    </div>, host);
}

const pdf = (d: Deck, v: string) => `${BASE}${d.id}/${d.file}?v=${encodeURIComponent(v)}`;
const path = (d: Deck, i: number) => `${d.id}/${i + 1}.jpg`;

export default function PresentationsPage() {
  const [m, setM] = useState<Manifest | null>(null);
  const [err, setErr] = useState(false);
  const [signed, setSigned] = useState<Record<string, string>>({}); // short-lived addresses of the team's pictures
  const [noFile, setNoFile] = useState(false);
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('All');
  const [copied, setCopied] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null); // the full screen layer, while it is open

  const sign = useCallback(async (paths: string[]) => {
    if (!paths.length) return;
    const { data } = await store().createSignedUrls(paths, 8 * 3600);
    if (data) setSigned((s) => ({ ...s, ...Object.fromEntries(data.flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as [string, string]] : []))) }));
  }, []);
  useEffect(() => {
    let gone = false;
    (async () => {
      const [site, team] = await Promise.all([
        fetch(`${BASE}manifest.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() as Promise<Manifest> : null)).catch(() => null),
        supabase.from('team_presentations').select('info').order('sort'),
      ]);
      if (gone) return;
      const ours = ((team.data ?? []) as { info: Deck }[]).map((x) => ({ ...x.info, team: true }));
      if (!site && !ours.length) { setErr(true); return; }
      setM({ version: site?.version ?? '', presentations: [...(site?.presentations ?? []), ...ours] });
      sign(ours.map((d) => path(d, 0)));
    })();
    return () => { gone = true; };
  }, [sign]);

  const deck = m?.presentations.find((d) => d.id === params.get('p')) ?? null;
  const n = deck ? Math.max(0, Math.min(deck.slides.length - 1, (Number(params.get('s')) || 1) - 1)) : 0;
  useEffect(() => { if (deck?.team) sign(deck.slides.map((_, i) => path(deck, i))); }, [deck, sign]);
  const pic = (d: Deck, i: number, v: string) => (d.team ? signed[path(d, i)] : `${BASE}${d.id}/${i + 1}.jpg?v=${encodeURIComponent(v)}`);
  // The PDF of a team presentation gets an address that works for one minute.
  const save = async (d: Deck) => {
    setNoFile(false);
    const { data } = await store().createSignedUrl(`${d.id}/${d.file}`, 60, { download: d.file });
    if (data?.signedUrl) window.location.assign(data.signedUrl); else setNoFile(true);
  };
  const pdfButton = (d: Deck, words: string) => (d.team
    ? <button className="btn-secondary" onClick={() => save(d)}><Download size={14} /> {words}</button>
    : <a className="btn-secondary" href={pdf(d, m!.version)} download={d.file}><Download size={14} /> {words}</a>);
  const twin = (d: Deck) => m?.presentations.find((x) => (d.of ? x.id === d.of : x.of === d.id));
  const open = useCallback((id: string | null, slide = 0, replace = false) => setParams(id ? { p: id, s: String(slide + 1) } : {}, { replace }), [setParams]);
  const go = useCallback((i: number) => { if (deck) open(deck.id, Math.max(0, Math.min(deck.slides.length - 1, i)), true); }, [deck, open]);
  const step = useCallback((d: number) => go(n + d), [go, n]);

  // Full screen has to start inside the click itself, so its layer is made here and filled after.
  const present = useCallback((id: string, slide: number) => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:200;background:#000';
    document.body.appendChild(el);
    el.requestFullscreen?.().catch(() => { /* phones without full screen still fill the window */ });
    setHost(el); open(id, slide, id === params.get('p'));
  }, [open, params]);
  const close = useCallback(() => { if (document.fullscreenElement) document.exitFullscreen().catch(() => { /* already out */ }); setHost(null); }, []);
  useEffect(() => {
    if (!host) return;
    const h = () => { if (!document.fullscreenElement) setHost(null); }; // Esc leaves full screen by itself
    document.addEventListener('fullscreenchange', h);
    return () => { document.removeEventListener('fullscreenchange', h); if (document.fullscreenElement === host) document.exitFullscreen().catch(() => { /* already out */ }); host.remove(); };
  }, [host]);
  // The browser's Back button closes the presentation, so the layer goes too.
  useEffect(() => { if (host && m && !deck) setHost(null); }, [host, m, deck]);

  useEffect(() => {
    if (!deck) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
      if (t?.closest('button,a') && e.key === ' ') return;
      const arrows = host ? [...NEXT, ...PREV] : ['ArrowRight', 'ArrowLeft'];
      if (arrows.includes(e.key)) { e.preventDefault(); step(PREV.includes(e.key) ? -1 : 1); }
      else if (host && e.key === 'Escape') close();
      else if (host && e.key === 'Home') go(0);
      else if (host && e.key === 'End') go(deck.slides.length - 1);
      else if (e.key === 'f' || e.key === 'F') { if (host) close(); else present(deck.id, n); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [deck, host, step, go, close, present, n]);

  const words = norm(query).split(/\s+/).filter(Boolean);
  const groups = useMemo(() => ['All', ...new Set(m?.presentations.map((d) => d.group) ?? [])], [m]);
  const found = useMemo(() => (m?.presentations ?? []).filter((d) => !d.of && (group === 'All' || d.group === group)).map((d) => {
    const about = norm([d.title, d.audience, d.group, d.description, d.keywords].join(' '));
    const all = `${about} ${norm(d.slides.map((s) => `${s.name} ${s.text}`).join(' '))}`;
    if (!words.every((w) => all.includes(w))) return null;
    const hits = words.length ? d.slides.map((s, i) => ({ i, s })).filter(({ s }) => words.every((w) => norm(`${s.name} ${s.text}`).includes(w))).slice(0, 3) : [];
    return { d, hits, rank: words.every((w) => about.includes(w)) ? 0 : 1 };
  }).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.rank - b.rank), [m, group, words.join(' ')]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async (d: Deck) => {
    try { await navigator.clipboard.writeText(new URL(`${BASE}${d.id}/${d.file}`, window.location.origin).href); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };

  if (err) return <EmptyState icon={PresentationIcon} title="The presentations could not be loaded" body="Check your internet connection, then open this page again." />;
  if (!m) return <div className="h-[70vh] skeleton rounded-card" />;

  const layer = host && deck && <FullScreen deck={deck} version={m.version} n={n} step={step} go={go} onClose={close} host={host} />;

  if (deck) {
    const s = deck.slides[n];
    const ctl = 'h-9 w-9 inline-flex items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-35 disabled:pointer-events-none';
    return (
      <div className="animate-fade-in">
        <button className="inline-flex items-center gap-1.5 text-body text-fg-muted hover:text-fg mb-3" onClick={() => open(null)}><ArrowLeft size={15} /> All presentations</button>
        <PageHeader icon={PresentationIcon} title={deck.title} subtitle={deck.audience}
          actions={<>
            {twin(deck) && <button className="btn-secondary" onClick={() => open(twin(deck)!.id, Math.min(n, twin(deck)!.slides.length - 1), true)}><Languages size={14} /> {deck.of ? 'English' : 'Kinyarwanda'}</button>}
            {!deck.team && <button className="btn-secondary" onClick={() => copy(deck)}>{copied ? <Check size={14} /> : <Link2 size={14} />} {copied ? 'Link copied' : 'Copy PDF link'}</button>}
            {pdfButton(deck, 'Download PDF')}
            <button className="btn-primary" onClick={() => present(deck.id, n)}><Maximize2 size={14} /> Full screen</button>
          </>} />
        {noFile && <p className="text-body mb-3" role="alert">The PDF could not be downloaded. Check your internet connection and try again.</p>}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4">
          <div className="min-w-0">
            <div className="aspect-video rounded-card overflow-hidden border border-line bg-black">
              {!host && <Player key={deck.id} deck={deck} version={m.version} n={n} onStep={step} onKey={(k) => (k === 'f' || k === 'F' ? present(deck.id, n) : k === 'Escape' ? undefined : k === 'Home' ? go(0) : k === 'End' ? go(deck.slides.length - 1) : step(PREV.includes(k) ? -1 : 1))} />}
            </div>
            <div className="flex items-center gap-1 mt-2">
              <button className={ctl} onClick={() => step(-1)} disabled={n === 0} aria-label="Previous slide"><ChevronLeft size={18} /></button>
              <span className="text-body text-fg-muted tabular-nums px-1">{n + 1} of {deck.slides.length}</span>
              <button className={ctl} onClick={() => step(1)} disabled={n === deck.slides.length - 1} aria-label="Next slide"><ChevronRight size={18} /></button>
              <span className="text-body font-medium truncate ml-1">{s.name}</span>
              <span className="ml-auto hidden md:block text-caption text-fg-subtle">Arrow keys change the slide. F opens full screen, Esc leaves it.</span>
            </div>
            <Box className="mt-3" title="What to say" icon={MessageSquareQuote}><p className="text-ui leading-relaxed">{s.say}</p></Box>
          </div>
          <div className="space-y-4">
            <Box title="About this presentation">
              <p className="text-body text-fg-muted leading-relaxed">{deck.description}</p>
              <div className="flex flex-wrap gap-1.5 mt-3"><Label icon={Layers}>{deck.slides.length} slides</Label><Label icon={Clock}>About {deck.minutes} min</Label><Label>{(deck.size / 1e6).toFixed(1)} MB</Label>{deck.by && <Label icon={Mic}>Presented by: {deck.by}</Label>}</div>
              {deck.team && <p className="text-body mt-3 flex gap-2"><Lock size={15} className="shrink-0 mt-0.5" /> Only for the team. Do not send this PDF outside Kivu Ride.</p>}
            </Box>
            <Box title="What you want at the end" icon={Target}><p className="text-body text-fg-muted leading-relaxed">{deck.goal}</p></Box>
            {deck.check && <Box title="Before you present" icon={AlertTriangle}><p className="text-body text-fg-muted leading-relaxed">{deck.check}</p></Box>}
          </div>
        </div>
        <h2 className="text-h3 font-semibold mt-6 mb-3">All slides</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3">
          {deck.slides.map((x, i) => (
            <button key={i} onClick={() => go(i)} aria-current={i === n ? 'true' : undefined} className="text-left group">
              <img src={pic(deck, i, m.version)} alt="" loading="lazy" className={`aspect-video w-full rounded-lg border-2 ${i === n ? 'border-accent' : 'border-line group-hover:border-fg-subtle'}`} />
              <span className={`block text-caption mt-1 truncate ${i === n ? 'font-semibold text-fg' : 'text-fg-muted'}`}>{i + 1}. {x.name}</span>
            </button>
          ))}
        </div>
        {layer}
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <PageHeader icon={PresentationIcon} title="Presentations" subtitle="For clients, drivers and our own team. Play it full screen in the meeting. The ones with a lock stay inside Kivu Ride." />
      {noFile && <p className="text-body mb-3" role="alert">The PDF could not be downloaded. Check your internet connection and try again.</p>}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <label className="relative block w-full sm:w-[340px]">
          <span className="sr-only">Search presentations</span>
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search: hotel, wedding, driver, invoice" className="input h-10 w-full pl-9 text-body" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {groups.map((g) => <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)} className={`h-10 px-3.5 rounded-[10px] border text-body ${g === group ? 'border-accent bg-accent/10 text-accent-fg font-semibold' : 'border-line text-fg-muted hover:bg-hover hover:text-fg'}`}>{g}</button>)}
        </div>
      </div>
      {found.length === 0 && <EmptyState icon={Search} title="Nothing matches" body="Try one word, like school, invoice or driver, or choose All." />}
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
        {found.map(({ d, hits }) => (
          <article key={d.id} className="card overflow-hidden flex flex-col">
            <button onClick={() => open(d.id)} className="block w-full" aria-label={`Open ${d.title}`}><img src={pic(d, 0, m.version)} alt="" className="aspect-video w-full object-cover" /></button>
            <div className="p-4 flex flex-col flex-1">
              <button onClick={() => open(d.id)} className="text-left text-h3 font-semibold leading-snug hover:underline">{d.title}</button>
              <p className="text-caption text-fg-muted mt-1 flex items-center gap-1.5">{d.team ? <Lock size={13} className="shrink-0" /> : <Users2 size={13} className="shrink-0" />} {d.audience}</p>
              <p className="text-body text-fg-muted mt-2.5 leading-relaxed">{d.description}</p>
              {hits.length > 0 && <div className="flex flex-wrap gap-1.5 mt-3">{hits.map(({ i, s }) => <button key={i} onClick={() => open(d.id, i)} className="text-caption rounded-md border border-line px-2 py-1 hover:bg-hover">Slide {i + 1}: {s.name}</button>)}</div>}
              <div className="flex flex-wrap items-center gap-2 mt-auto pt-4">
                <button className="btn-primary" onClick={() => present(d.id, 0)}><Play size={14} /> Present</button>
                {pdfButton(d, 'PDF')}
                {twin(d) && <button className="btn-secondary" onClick={() => open(twin(d)!.id)}><Languages size={14} /> Kinyarwanda</button>}
                <span className="ml-auto text-caption text-fg-subtle">{d.slides.length} slides, about {d.minutes} min</span>
              </div>
            </div>
          </article>
        ))}
      </div>
      {layer}
    </div>
  );
}
