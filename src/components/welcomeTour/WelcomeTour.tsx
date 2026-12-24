import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import type { Access } from '../../os/access';
import { pageOfPath } from '../../os/registry';
import { FILES_READY, fullTour, TOUR_VERSION, TourStep, whatsNewTour } from './stories';
import { OPEN_TOUR_EVENT } from './events';
import '../mrKivu.css';
import './tour.css';

// Mr. Kivu's welcome tour. Shown once per person per tour version (table
// mr_kivu_tour_seen): the full tour to a new colleague, the short "what's
// new" one if they saw an older version. It is written down as seen BEFORE it
// opens, so a reload never brings it back; if that fails, it stays closed. Always skippable; opened
// again from Mr. Kivu's panel (the map button fires 'mrkivu:tour').
// Ctrl/Cmd + J and the orb stay where they are; the tour points at the real
// buttons and menus, opening the page a step talks about.



type Rect = { top: number; left: number; width: number; height: number };
type Run = { steps: TourStep[]; auto: boolean };

const PAD = 6;
// Accounts from before this day met Mr. Kivu already (what they saw was never saved).
const MET_BEFORE = '2026-12-25';
// A query is only sent once it is awaited.
const markSeen = async (row: { profile_id: string; version: number; outcome: 'finished' | 'skipped'; step_reached: number; steps: number }) =>
  !(await supabase.from('mr_kivu_tour_seen').upsert({ ...row, seen_at: new Date().toISOString() })).error;
const firstName = (name?: string | null) => {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const first = parts.find((p) => p !== p.toUpperCase()) ?? parts[0];
  return first ? `${first[0].toUpperCase()}${first.slice(1).toLowerCase()}` : '';
};

// Shown at all (not display:none, not invisible)? Elements in a scrolled
// strip (the page chips on a phone) count: we scroll them into view.
function shown(el: Element) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && Number(s.opacity) !== 0;
}
const inView = (r: DOMRect) => r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;

function findTarget(selectors: string[] | undefined, scroll: boolean): Rect | null {
  for (const sel of selectors ?? []) {
    let list: NodeListOf<Element>;
    try { list = document.querySelectorAll(sel); } catch { continue; }
    for (const el of Array.from(list)) {
      if (el.closest('[data-tour-ui]') || !shown(el)) continue;
      let r = el.getBoundingClientRect();
      if (!inView(r) && scroll) { el.scrollIntoView({ block: 'nearest', inline: 'center' }); r = el.getBoundingClientRect(); }
      if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) continue;
      return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
    }
  }
  return null;
}

export default function WelcomeTour({ access }: { access: Access }) {
  const { profile, realProfile, viewing } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [run, setRun] = useState<Run | null>(null);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  const startPath = useRef<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(240);
  const checked = useRef<string | null>(null);

  const ctx = useMemo(() => ({ access, firstName: firstName(access.profile?.full_name ?? profile?.full_name), files: FILES_READY }), [access, profile?.full_name]);

  const begin = useCallback((steps: TourStep[], auto: boolean) => {
    if (!steps.length) return;
    startPath.current = window.location.pathname + window.location.search;
    setI(0);
    setRun({ steps, auto });
  }, []);

  // The tour's words follow the latest access, but a change in access must not
  // restart the login check (duties, plan and grants load just after sign-in).
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const hasProfile = !!access.profile;

  // At login: has this person seen the newest tour? (Not while Administration
  // is looking at someone else's dashboard: that is theirs to see.)
  useEffect(() => {
    const me = realProfile?.id;
    if (!me || viewing || !hasProfile || checked.current === me) return;
    let cancelled = false;
    let done = false;
    const t = window.setTimeout(async () => {
      checked.current = me;
      const { data, error } = await supabase.from('mr_kivu_tour_seen').select('version').eq('profile_id', me);
      if (cancelled) return;
      done = true;
      // No table yet (migration not applied) or no network: say nothing.
      if (error) return;
      const seen = Math.max(0, ...((data ?? []) as { version: number }[]).map((r) => r.version));
      if (seen >= TOUR_VERSION) return;
      const isNew = seen === 0 && (realProfile?.created_at ?? '') >= MET_BEFORE;
      const steps = seen === 0 ? (isNew ? fullTour(ctxRef.current) : []) : whatsNewTour(ctxRef.current, seen);
      const saved = await markSeen({ profile_id: me, version: TOUR_VERSION, outcome: steps.length ? 'skipped' : 'finished', step_reached: steps.length ? 1 : 0, steps: steps.length });
      if (saved && steps.length && !cancelled) begin(steps, true);
    }, 1200);
    // Stopped before it answered (someone else's dashboard opened, signed out): check again next time.
    return () => { cancelled = true; window.clearTimeout(t); if (!done) checked.current = null; };
  }, [realProfile?.id, realProfile?.created_at, viewing, hasProfile, begin]);

  // From Mr. Kivu's panel, or ?tour=1 (?tour=new for the short one) in the address.
  useEffect(() => {
    const open = () => begin(fullTour(ctx), false);
    window.addEventListener(OPEN_TOUR_EVENT, open);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, open);
  }, [ctx, begin]);
  useEffect(() => {
    if (!access.profile || !new URLSearchParams(loc.search).has('tour')) return;
    const p = new URLSearchParams(loc.search);
    const which = p.get('tour');
    p.delete('tour');
    nav({ pathname: loc.pathname, search: p.toString() ? `?${p}` : '' }, { replace: true });
    // ?tour=new: the short "what's new" of the newest version.
    begin(which === 'new' ? whatsNewTour(ctx, TOUR_VERSION - 1) : fullTour(ctx), false);
  }, [loc.search, loc.pathname, access.profile, ctx, begin, nav]);

  const step = run?.steps[i];

  // Open the page the step is about (only pages this person can open).
  useEffect(() => {
    if (!step?.page) return;
    if (!pageOfPath(step.page, access)) return;
    if (window.location.pathname !== step.page) nav(step.page);
  }, [step, access, nav]);

  // Follow what we point at: pages load lazily and menus slide in.
  useEffect(() => {
    if (!step) return;
    // Scroll what we point at into view while the step settles, then leave the scrolling to the person.
    const until = Date.now() + 1500;
    const measure = () => { setRect(findTarget(step.target, Date.now() < until)); setVw(window.innerWidth); };
    measure();
    const t = window.setInterval(measure, 200);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.clearInterval(t); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step]);
  useLayoutEffect(() => { if (card.current) setCardH(card.current.offsetHeight); }, [step, rect, vw]);

  const close = useCallback((outcome: 'finished' | 'skipped') => {
    if (!run) return;
    const me = realProfile?.id;
    // Replays are recorded only when finished, so a skipped replay never undoes a finished tour.
    if (me && !viewing && (run.auto || outcome === 'finished')) {
      void markSeen({ profile_id: me, version: TOUR_VERSION, outcome, step_reached: i + 1, steps: run.steps.length });
    }
    setRun(null); setRect(null);
    const back = startPath.current;
    startPath.current = null;
    if (back && back !== window.location.pathname + window.location.search) nav(back);
  }, [run, i, realProfile?.id, viewing, nav]);

  const last = !!run && i === run.steps.length - 1;
  const next = useCallback(() => { if (!run) return; if (i >= run.steps.length - 1) close('finished'); else setI(i + 1); }, [run, i, close]);
  const back = useCallback(() => setI((x) => Math.max(0, x - 1)), []);
  // The part of the tour this step is in, and where the next part starts.
  const part = run && step?.chapter ? run.steps.filter((x) => x.chapter === step.chapter) : [];
  const partAt = step ? part.indexOf(step) : -1;
  const nextPart = run && step?.chapter ? run.steps.findIndex((x, n) => n > i && x.chapter !== step.chapter && x.chapter !== undefined) : -1;

  useEffect(() => {
    if (!run) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close('skipped'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [run, next, back, close]);

  if (!run || !step) return null;
  const canSkipPart = i > 0 && nextPart > i + 1 && part.length - partAt > 2;

  // Where the card goes: beside what we point at when there is room, under or
  // over it otherwise; on a phone, at the bottom (or top if the target is low).
  const W = Math.min(380, vw - 24);
  const H = window.innerHeight;
  let pos: { left: number; top: number };
  const phone = vw < 640;
  // The "click here" label: centred on the target, or lined up with its edge near the side of the screen.
  const hintW = step.hint ? step.hint.length * 6.6 + 22 : 0;
  const gap = 16 + (rect ? Math.max(0, hintW - rect.width) : 0);
  const hintAlign = !rect ? 'center' : rect.left + rect.width / 2 - hintW / 2 < 8 ? 'start' : rect.left + rect.width / 2 + hintW / 2 > vw - 8 ? 'end' : 'center';
  if (!rect) pos = { left: (vw - W) / 2, top: Math.max(12, (H - cardH) / 2) };
  else if (phone) pos = { left: 12, top: rect.top + rect.height / 2 > H / 2 ? 12 + 48 : H - cardH - 12 - 56 };
  else if (rect.left + rect.width + gap + W < vw - 8) pos = { left: rect.left + rect.width + gap, top: rect.top + rect.height / 2 - cardH / 2 };
  else if (rect.left - gap - W > 8) pos = { left: rect.left - gap - W, top: rect.top + rect.height / 2 - cardH / 2 };
  else if (rect.top + rect.height + 16 + cardH < H - 8) pos = { left: rect.left + rect.width / 2 - W / 2, top: rect.top + rect.height + 16 };
  else pos = { left: rect.left + rect.width / 2 - W / 2, top: rect.top - 16 - cardH };
  pos.left = Math.min(Math.max(12, pos.left), vw - W - 12);
  pos.top = Math.min(Math.max(12, pos.top), H - cardH - 12);

  // The hint sits on the side of the target facing away from the card.
  const hintBelow = !rect ? false : rect.top < 60 ? true : rect.top + rect.height + 40 > H ? false : pos.top < rect.top;
  // ...and when it can't (a target at the very top), the card makes room for it.
  if (rect && step.hint) {
    if (hintBelow && pos.top >= rect.top + rect.height - 1 && pos.top < rect.top + rect.height + 44) pos.top = Math.min(rect.top + rect.height + 44, H - cardH - 12);
    if (!hintBelow && pos.top + cardH <= rect.top + 1 && pos.top + cardH > rect.top - 44) pos.top = Math.max(12, rect.top - 44 - cardH);
  }

  return (
    <div data-tour-ui className="mkt-root" role="presentation">
      {/* The dimmed page, with a hole over what we point at (clicks there go through). */}
      {rect ? (
        <>
          <div className="mkt-block" style={{ left: 0, top: 0, width: '100vw', height: Math.max(0, rect.top) }} />
          <div className="mkt-block" style={{ left: 0, top: rect.top + rect.height, width: '100vw', bottom: 0 }} />
          <div className="mkt-block" style={{ left: 0, top: rect.top, width: Math.max(0, rect.left), height: rect.height }} />
          <div className="mkt-block" style={{ left: rect.left + rect.width, top: rect.top, right: 0, height: rect.height }} />
          <div className="mkt-hole" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} />
          {step.hint && (
            <div className={`mkt-hint ${hintBelow ? 'mkt-hint-below' : 'mkt-hint-above'}`}
              style={{
                left: hintAlign === 'start' ? Math.max(8, rect.left) : hintAlign === 'end' ? rect.left + rect.width : rect.left + rect.width / 2,
                top: hintBelow ? rect.top + rect.height + 8 : rect.top - 8,
                transform: `translate(${hintAlign === 'start' ? '0' : hintAlign === 'end' ? '-100%' : '-50%'}, ${hintBelow ? '0' : '-100%'})`,
                ['--ax' as string]: hintAlign === 'start' ? `${Math.min(rect.width / 2, hintW - 14)}px` : hintAlign === 'end' ? `calc(100% - ${Math.min(rect.width / 2, hintW - 14)}px)` : '50%',
              }}>
              {step.hint}
            </div>
          )}
        </>
      ) : <div className="mkt-block" style={{ inset: 0 }} />}

      <div ref={card} role="dialog" aria-modal="true" aria-labelledby="mkt-title" aria-describedby="mkt-body"
        className="mkt-card mk-glass" style={{ left: pos.left, top: pos.top, width: W }} key={step.id}>
        <div className="flex items-start gap-3">
          <span className="mk-orb block shrink-0 mt-0.5" data-state="idle" style={{ width: 34, height: 34 }} aria-hidden />
          <div className="flex-1 min-w-0">
            <p className="text-caption text-fg-muted truncate">
              {step.chapter && part.length > 1 ? <>{step.chapter} · {partAt + 1} of {part.length}</> : <>Mr. Kivu · {i + 1} of {run.steps.length}</>}
            </p>
            <h2 id="mkt-title" className="text-ui font-semibold tracking-tight mt-0.5">{step.title}</h2>
          </div>
          <button onClick={() => close('skipped')} className="btn-ghost p-1.5 rounded-full -mr-1 -mt-1" aria-label="Skip the tour" title="Skip the tour (Esc)"><X size={15} /></button>
        </div>
        <div id="mkt-body" className="mt-2.5 text-body text-fg-muted leading-relaxed">
          <p>{step.body}</p>
          {step.points && (
            <ul className="mt-2 space-y-1">
              {step.points.map((p) => <li key={p} className="flex gap-2"><span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-accent shrink-0" />{p}</li>)}
            </ul>
          )}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {run.steps.length <= 14 ? (
            <div className="flex-1 flex items-center gap-1" aria-hidden>
              {run.steps.map((s, n) => <span key={s.id} className={`h-1.5 rounded-full transition-all ${n === i ? 'w-4 bg-accent' : n < i ? 'w-1.5 bg-accent/50' : 'w-1.5 bg-line-strong'}`} />)}
            </div>
          ) : (
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="h-1.5 rounded-full bg-line-strong/60 overflow-hidden" role="progressbar" aria-label="Tour progress" aria-valuemin={1} aria-valuemax={run.steps.length} aria-valuenow={i + 1}>
                <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${((i + 1) / run.steps.length) * 100}%` }} />
              </div>
              {canSkipPart && <button onClick={() => setI(nextPart)} className="self-start text-caption font-medium text-accent-fg hover:underline">Skip this part</button>}
            </div>
          )}
          {i === 0
            ? <button onClick={() => close('skipped')} className="btn-ghost h-8 px-3 text-small">Skip</button>
            : <button onClick={back} className="btn-secondary h-8 px-3"><ArrowLeft size={14} /> Back</button>}
          <button onClick={next} autoFocus className="btn-primary h-8 px-3">
            {last ? <><Check size={14} /> Done</> : i === 0 ? <>Show me <ArrowRight size={14} /></> : <>Next <ArrowRight size={14} /></>}
          </button>
        </div>
      </div>
    </div>
  );
}
