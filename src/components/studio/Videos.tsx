import { FormEvent, useState } from 'react';
import { Check, Download, ExternalLink, Play } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { Field, Loading, NotLoaded, Save } from '../fleetMoney/parts';
import { useAct } from '../../lib/rooms';
import { kigaliToday } from '../../lib/kigali';
import { useStudioUrl } from '../../lib/studio';
import { downloadVideo, useVideos } from '../../lib/videos';
import { FilmOf, films, GROUPS, isOut, LANGUAGE, PLACES, Shape, shapeFor, size, Video, VideoFilter, VideoPlace } from '../../lib/videoRules';
import { clock } from '../../lib/studioRules';
import { SimpleSection } from '../../ui/simple';
import { dayText } from './bits';

const FILTERS: [VideoFilter, string][] = [['all', 'All'], ['not', 'Not posted'], ['posted', 'Posted']];
const day = (d: string) => dayText(d, { day: 'numeric', month: 'short' });

/** Every finished video: get the file, and mark where it is posted (MD, 27 Dec 2026). */
export default function Videos({ lead }: { lead: boolean }) {
  const q = useVideos();
  const [filter, setFilter] = useState<VideoFilter>('all');
  const [mark, setMark] = useState<{ v: Video; place: VideoPlace } | null>(null);
  const [watch, setWatch] = useState<{ v: Video; shape: Shape } | null>(null);
  if (!q.data) return q.error ? <NotLoaded /> : <Loading />;
  const l = q.data, posted = l.filter(isOut).length, shown = films(l, filter);
  const n: Record<VideoFilter, number> = { all: l.length, not: l.length - posted, posted };
  if (!l.length) return <p className="text-fg-muted">No videos here yet.</p>;
  return (<>
    <div>
      <p className="text-[20px] font-semibold">{posted ? `${posted} of ${l.length} videos posted.` : `${l.length} videos, none posted yet.`}</p>
      <p className="text-fg-muted">Each language counts as one video. YouTube takes the wide file. Instagram, TikTok and X take the tall one.</p>
      <div role="group" aria-label="Show" className="mt-4 flex flex-wrap gap-2">{FILTERS.map(([k, t]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={`min-h-[44px] px-4 rounded-[10px] border text-[15px] ${filter === k ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`}>{t} <span className="tabular-nums text-fg-muted">{n[k]}</span></button>)}</div>
    </div>
    {!shown.length && <p className="text-fg-muted">{filter === 'posted' ? 'Nothing is posted yet.' : 'Everything is posted.'}</p>}
    {GROUPS.map(([g, title]) => { const x = shown.filter((f) => f.grp === g); return x.length > 0 && <SimpleSection key={g} title={title}><ul className="divide-y divide-line border-b border-line">{x.map((f) => <Film key={f.film} f={f} lead={lead} onMark={(v, place) => setMark({ v, place })} onWatch={(v, shape) => setWatch({ v, shape })} />)}</ul></SimpleSection>; })}
    {mark && <Mark {...mark} onClose={() => setMark(null)} />}
    {watch && <Watch {...watch} onClose={() => setWatch(null)} />}
  </>);
}

function Film({ f, lead, onMark, onWatch }: { f: FilmOf; lead: boolean; onMark: (v: Video, p: VideoPlace) => void; onWatch: (v: Video, s: Shape) => void }) {
  const cover = useStudioUrl(f.cover), first = f.versions[0], shape: Shape = first.tall ? 'tall' : 'wide';
  return (
    <li className="py-6 flex gap-5 max-sm:flex-col">
      <div className="flex gap-4 sm:w-[300px] shrink-0 items-start">
        <button type="button" disabled={!first[shape]} onClick={() => onWatch(first, shape)} aria-label={`Watch ${f.name}`} className="relative w-[84px] shrink-0 aspect-[9/16] overflow-hidden rounded-[12px] border border-line bg-inset">
          {cover && <img src={cover} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
          {first[shape] && <span className="absolute right-1.5 bottom-1.5 h-7 w-7 grid place-items-center rounded-full bg-black/60 text-white"><Play size={13} fill="currentColor" /></span>}
        </button>
        <div className="min-w-0"><h3 className="font-semibold text-[17px] leading-snug">{f.name}</h3>{f.about && <p className="text-[15px] text-fg-muted">{f.about}</p>}{f.seconds && <p className="text-[14px] text-fg-muted tabular-nums">{clock(f.seconds)} long</p>}</div>
      </div>
      <ul className="flex-1 min-w-0 flex flex-col gap-6">{f.versions.map((v) => <Version key={v.id} v={v} lead={lead} onMark={(p) => onMark(v, p)} onWatch={(x) => onWatch(v, x)} />)}</ul>
    </li>
  );
}

function Version({ v, lead, onMark, onWatch }: { v: Video; lead: boolean; onMark: (p: VideoPlace) => void; onWatch: (s: Shape) => void }) {
  const [busy, setBusy] = useState<Shape | ''>(''), [error, setError] = useState('');
  const get = async (s: Shape) => { setBusy(s); setError(''); try { await downloadVideo(v, s); } catch (e) { setError((e as Error).message); } setBusy(''); };
  return (
    <li>
      <p className="flex flex-wrap items-baseline gap-x-3"><b className="font-medium">{LANGUAGE[v.language]}</b><span className={`text-[15px] ${isOut(v) ? 'text-success font-medium' : 'text-fg-muted'}`}>{isOut(v) ? 'Posted' : 'Not posted'}</span>{v.voice === 'later' && <span className="text-[15px] text-attention font-medium">Music only, the voice comes later</span>}</p>
      <div className="flex flex-wrap items-center gap-x-5">{(['tall', 'wide'] as const).map((s) => v[s] && (
        <span key={s} className="inline-flex items-center"><button type="button" disabled={!!busy} onClick={() => void get(s)} aria-label={`Download ${v.name}, ${LANGUAGE[v.language]}, ${s === 'tall' ? 'for the phone' : 'for YouTube'}`} className="min-h-[44px] inline-flex items-center gap-1.5 link disabled:opacity-60"><Download size={16} /> {busy === s ? 'Opening' : s === 'tall' ? 'Tall file' : 'Wide file'} <span className="text-[14px] text-fg-muted">{size(v[`${s}_bytes`])}</span></button>
          <button type="button" onClick={() => onWatch(s)} aria-label={`Watch ${v.name}, ${LANGUAGE[v.language]}, ${s === 'tall' ? 'for the phone' : 'for YouTube'}`} className="h-11 w-9 grid place-items-center text-fg-muted hover:text-fg"><Play size={15} /></button></span>))}
        {!v.tall && !v.wide && <span className="min-h-[44px] inline-flex items-center text-[15px] text-fg-muted">The file is not here yet</span>}</div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-2"><span className="text-[15px] text-fg-muted mr-1">Posted on</span>{PLACES.map((p) => {
        const o = v.out.find((x) => x.platform === p), look = `min-h-[44px] px-3.5 rounded-[10px] border text-[15px] inline-flex items-center gap-1.5 ${o ? 'border-accent bg-accent-muted font-semibold' : 'border-line text-fg-muted'}`;
        const inside = <>{o && <Check size={15} className="text-success" />}{p}{o ? <span className="font-normal text-fg-muted">{day(o.posted_on)}</span> : ''}</>;
        return <span key={p} className="inline-flex items-center">{lead ? <button type="button" aria-label={o ? `${p}, posted on ${day(o.posted_on)}. Change it` : `${p}, not posted. Mark as posted`} onClick={() => onMark(p)} className={`${look} hover:bg-hover`}>{inside}</button> : <span className={look}>{inside}<span className="sr-only">{o ? ', posted' : ', not posted'}</span></span>}
          {o?.url && <a href={o.url} target="_blank" rel="noreferrer" aria-label={`Open it on ${p}`} className="h-11 w-10 grid place-items-center link"><ExternalLink size={16} /></a>}</span>;
      })}</div>
    </li>
  );
}

function Mark({ v, place, onClose }: { v: Video; place: VideoPlace; onClose: () => void }) {
  const was = v.out.find((x) => x.platform === place), today = kigaliToday();
  const { busy, error, act } = useAct(['studio']);
  const [on, setOn] = useState(was?.posted_on ?? today), [url, setUrl] = useState(was?.url ?? '');
  const save = async (e: FormEvent) => { e.preventDefault(); if ((await act('video_is_out', { p_id: v.id, p_platform: place, p_day: on, p_url: url })).ok) onClose(); };
  return (
    <Modal open onClose={onClose} title={was ? `Posted on ${place}` : `Is it posted on ${place}?`} subtitle={`${v.name}, ${LANGUAGE[v.language]}`}>
      <form onSubmit={(e) => void save(e)} className="space-y-5 text-[16px]">
        {!was && <p className="text-fg-muted">{shapeFor(place) === 'wide' ? 'YouTube takes the wide file.' : `${place} takes the tall file.`}</p>}
        <div><p className="font-medium mb-1.5">Which day?</p><DateInput value={on} max={today} onChange={setOn} /></div>
        <Field label="The link, if you have it" hint="You can add it later.">{(id) => <input id={id} className="input" type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
        <Save busy={busy} error={error}>{was ? 'Save' : 'Yes, it is posted'}</Save>
        {was && <button type="button" disabled={busy} className="min-h-[44px] text-fg-muted hover:text-danger" onClick={() => void act('video_not_out', { p_id: v.id, p_platform: place }).then((r) => { if (r.ok) onClose(); })}>It is not posted there</button>}
      </form>
    </Modal>
  );
}

function Watch({ v, shape, onClose }: { v: Video; shape: Shape; onClose: () => void }) {
  const url = useStudioUrl(v[shape]);
  return <Modal open onClose={onClose} title={v.name} subtitle={`${LANGUAGE[v.language]}, ${shape === 'tall' ? 'for the phone' : 'for YouTube'}`}>{url ? <video src={url} controls autoPlay playsInline className="mx-auto max-h-[68vh] w-auto max-w-full rounded-[12px] bg-black" /> : <Loading />}</Modal>;
}
