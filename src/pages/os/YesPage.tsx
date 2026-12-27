import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Cover, dayText, PurposeTag } from '../../components/studio/bits';
import { Decide } from '../../components/studio/Decide';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { useWaitingYes } from '../../lib/waitingYes';
import { KIND, totalSeconds } from '../../lib/studioRules';
import { shiftEnds, shiftStarts, useRotaDays } from '../../lib/rota';
import { useDuties } from '../../lib/callTickets';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

const s = (n: number) => (n === 1 ? '' : 's');
/** Everything that waits for a yes, in one place (MD, 27 Dec 2026). */
export default function YesPage() {
  const w = useWaitingYes();
  const holder = useDuties().social_media?.profile_id ?? null;
  const today = kigaliToday();
  const rota = useRotaDays(shiftDay(today, -1), shiftDay(today, 21)).data;
  const [said, setSaid] = useState('');
  const name = (holder && w.studio?.people[holder]) || 'Social media';
  const list = 'divide-y divide-line border-b border-line';
  return (
    <SimplePage over="Your approvals" title={w.loading ? 'What waits for your yes' : w.count ? `${w.count} thing${s(w.count)} wait${w.count === 1 ? 's' : ''} for your yes.` : 'Nothing waits for your yes.'}>
      {w.failed && <NotLoaded />}
      {said && <p role="status" className="-mt-8 text-success font-medium">{said}</p>}
      {w.loading ? <Loading /> : <>
        {w.films.length > 0 && <SimpleSection title="Filming time"><ul className={list}>{w.films.map((f) => {
          // Shifts of the same person at that time, planned already.
          const from = Date.parse(`${f.day}T${f.from_t.slice(0, 5)}:00+02:00`), to = Date.parse(`${f.day}T${f.to_t.slice(0, 5)}:00+02:00`);
          const shift = (rota ?? []).find((r) => r.agent_id === holder && shiftStarts(r) < to && shiftEnds(r) > from);
          const night = (rota ?? []).find((r) => r.agent_id === holder && r.slot === 'night' && shiftEnds(r) <= from && shiftEnds(r) > from - 6 * 3600_000);
          const what = f.posts.map((id) => w.studio?.posts.find((p) => p.id === id)?.title).filter(Boolean);
          return <li key={f.id} className="py-6 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"><div><p className="text-[18px] font-medium">{name}, {dayText(f.day)}, {f.from_t.slice(0, 5)} to {f.to_t.slice(0, 5)}</p><p className="text-fg-muted">{f.place}{f.needs_car ? ', with a car' : ''}{what.length ? `. For ${what.map((x) => `“${x}”`).join(' and ')}` : ''}</p>{shift ? <p className="text-attention font-medium">{name} has a shift at that time.</p> : night ? <p className="text-attention font-medium">{name} finishes a night shift that morning.</p> : rota && <p className="text-fg-muted">No shift at that time.</p>}</div><Decide fn="decide_filming" id={f.id} no="No" why="Why not?" onDone={(y) => setSaid(y ? `Yes. ${name}, and the head of the Call Center, are told.` : `No. ${name} is told.`)} /></li>;
        })}</ul></SimpleSection>}
        {w.posts.length > 0 && <SimpleSection title="Social media"><ul className={list}>{w.posts.map((p) => (
          <li key={p.id} className="py-6 grid grid-cols-[96px_minmax(0,1fr)] sm:grid-cols-[132px_minmax(0,1fr)] gap-5 sm:gap-8"><Link to={`/growth/studio?p=${p.id}`} aria-label={`Open ${p.title}`}><Cover p={p} /></Link>
            <div className="min-w-0"><p className="text-fg-muted">{p.ask === 'script' ? 'A script, before filming' : p.ask === 'boost' ? `Boost it with ${rwf(Number(p.budget))}` : `Ready to post${p.post_date ? ` on ${dayText(p.post_date)}` : ''}`}</p><p className="text-[20px] font-semibold leading-snug">{p.title}</p>
              <p className="mt-1 flex flex-wrap gap-x-4">{p.kind && <span>{KIND[p.kind].label}</span>}<PurposeTag p={p.purpose} />{p.medium === 'video' && p.scenes.length > 0 && <span className="text-fg-muted">{totalSeconds(p.scenes)} seconds</span>}</p>
              {p.cards.length > 0 && <p className="mt-1">With {p.cards.map((c) => c.name).filter(Boolean).join(', ')}</p>}
              {p.one_thing && <p className="mt-1">People must remember: {p.one_thing}</p>}
              {p.ask === 'post' && <div className="mt-3 grid gap-4 lg:grid-cols-2">{([['Kinyarwanda', p.captions.rw], ['English', p.captions.en], ['French', p.captions.fr]] as const).map(([l, t]) => t && <div key={l}><p className="text-[14px] text-fg-muted">{l}</p><p className="whitespace-pre-line break-words">{t}</p></div>)}</div>}
              <div className="mt-4 col-span-2">{p.ask === 'script' ? <Link to={`/growth/studio?p=${p.id}`} className="btn-primary min-h-[48px] px-6 inline-flex items-center text-[16px]">Read it and answer</Link> : <Decide key={p.ask} fn="decide_studio" id={p.id} yes={p.ask === 'boost' ? 'Yes, boost it' : 'Yes, post it'} no={p.ask === 'boost' ? 'No' : undefined} why={p.ask === 'boost' ? 'Why not?' : undefined} onDone={() => setSaid(`${name} is told.`)} />}</div></div></li>))}</ul></SimpleSection>}
        {w.lines.length > 0 && <SimpleSection title="Everything else"><ul className={list}>{w.lines.map((l) => <li key={l.id} className="flex items-center gap-4 py-[18px]"><div className="flex-1 min-w-0"><p className="font-medium">{l.title}</p><p className="text-[14px] text-fg-muted">{l.note}</p></div><Link to={l.to} className={simpleButton} aria-label={`Open: ${l.title}`}>Open</Link></li>)}</ul></SimpleSection>}
      </>}
    </SimplePage>
  );
}
