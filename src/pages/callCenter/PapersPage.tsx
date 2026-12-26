import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CarPapers, cellText, DriverPapers, longDay, stateOf } from '../../components/finesPapers/PaperForms';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { DRIVER_PAPER, PAPER, PAPER_KINDS, PaperBoard, PaperCar, PaperDriver, PaperKind, usePaperBoard } from '../../lib/finesPapers';
import { useAccess } from '../../os/access';
import { SimplePage } from '../../ui/simple';

type CarFilter = 'all' | 'missing' | 'soon' | 'year';
type DriverFilter = 'confirm' | 'missing' | 'all';

const newest = (d: PaperDriver) => d.docs.find((x) => x.kind === d.needs && x.state !== 'returned') ?? null;
export const toConfirm = (b: PaperBoard) => b.drivers.filter((d) => d.docs.some((x) => x.state === 'waiting' && !x.mine));
function driverText(d: PaperDriver): { text: string; tone: string } {
  if (d.docs.some((x) => x.state === 'waiting')) return { text: d.docs.some((x) => x.state === 'waiting' && !x.mine) ? 'To confirm' : 'Waiting to be confirmed', tone: 'text-attention' };
  if (d.needs && !d.have) { const r = d.docs.find((x) => x.kind === d.needs && x.state === 'returned'); return { text: r ? `Sent back: ${r.note}` : 'Missing', tone: 'text-danger' }; }
  return d.needs ? { text: newest(d)?.state === 'confirmed' ? 'Confirmed' : 'On file', tone: 'text-success' } : { text: 'Nothing needed now', tone: 'text-fg-muted' };
}

/** The papers of every car and every driver, in one place (MD, 26 Dec 2026). */
export default function PapersPage() {
  const a = useAccess();
  const q = usePaperBoard();
  const [params, setParams] = useSearchParams();
  const [cf, setCf] = useState<CarFilter>('all');
  const [df, setDf] = useState<DriverFilter | null>(null);
  const [text, setText] = useState('');
  const [car, setCar] = useState<{ id: string; kind?: PaperKind } | null>(null);
  const [driver, setDriver] = useState<string | null>(null);
  const b = q.data;
  if (!b) return <SimplePage over="Papers" title="Car and driver papers">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;

  const tab = params.get('t') === 'drivers' ? 'drivers' : 'cars';
  const go = (t: string) => { setParams(t === 'cars' ? {} : { t }, { replace: true }); setText(''); };
  const states = (c: PaperCar) => PAPER_KINDS.map((k) => stateOf(c.cells[k], b.today));
  const carIn: Record<CarFilter, (c: PaperCar) => boolean> = { all: () => true, missing: (c) => states(c).some((x) => x === 'missing' || x === 'ended'), soon: (c) => states(c).includes('soon'), year: (c) => !c.year };
  const confirm = toConfirm(b);
  const driverIn: Record<DriverFilter, (d: PaperDriver) => boolean> = { confirm: (d) => confirm.includes(d), missing: (d) => !!d.needs && !d.have, all: () => true };
  const dFilter = df ?? (confirm.length ? 'confirm' : 'missing');
  const find = text.trim().toLowerCase();
  const cars = b.cars.filter((c) => carIn[cf](c) && (!find || `${c.plate} ${c.plate.replace(/\s/g, '')} ${c.name}`.toLowerCase().includes(find)));
  const drivers = b.drivers.filter((d) => driverIn[dFilter](d) && (!find || `${d.name} ${d.car ?? ''}`.toLowerCase().includes(find)));
  const all = b.cars.flatMap(states).filter((x) => x !== 'not_needed'), need = b.drivers.filter((d) => d.needs);
  const missing = all.filter((x) => x === 'missing' || x === 'ended').length + need.filter((d) => !d.have).length;
  const total = all.length + need.length;
  const picked = b.cars.find((c) => c.id === car?.id), person = b.drivers.find((d) => d.id === driver);
  const chip = (on: boolean) => `min-h-[44px] px-4 rounded-[10px] border text-[15px] ${on ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`;

  return (
    <SimplePage over={`${total - missing} of ${total} papers are here and good.`} title={missing ? `${missing} papers to find` : 'Every paper is here'}>
      <div className="-mt-4 space-y-5">
        <div role="tablist" aria-label="Papers" className="flex gap-6 border-b border-line">
          {([['cars', `Cars (${b.cars.length})`], ['drivers', `Drivers${confirm.length ? `, ${confirm.length} to confirm` : ''}`]] as const).map(([k, t]) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => go(k)} className={`min-h-[48px] -mb-px border-b-2 text-[17px] ${tab === k ? 'border-accent font-semibold' : 'border-transparent text-fg-muted hover:text-fg'}`}>{t}</button>))}
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === 'cars'
            ? ([['all', 'All'], ['missing', 'Missing or ended'], ['soon', 'Ends in 30 days'], ['year', 'No year yet']] as [CarFilter, string][]).map(([k, t]) => <button key={k} type="button" aria-pressed={cf === k} className={chip(cf === k)} onClick={() => setCf(k)}>{t} {b.cars.filter(carIn[k]).length}</button>)
            : ([['confirm', 'To confirm'], ['missing', 'Missing'], ['all', 'All']] as [DriverFilter, string][]).map(([k, t]) => <button key={k} type="button" aria-pressed={dFilter === k} className={chip(dFilter === k)} onClick={() => setDf(k)}>{t} {b.drivers.filter(driverIn[k]).length}</button>)}
          <input type="search" className="input !min-h-[44px] w-full sm:w-56 sm:ml-auto" value={text} onChange={(e) => setText(e.target.value)} placeholder={tab === 'cars' ? 'Search a plate' : 'Search a name or plate'} aria-label={tab === 'cars' ? 'Search a plate' : 'Search a name or plate'} />
        </div>

        {tab === 'cars' ? (cars.length === 0 ? <p className="py-6 text-fg-muted">No car here.</p> : <>
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-[15px]">
              <thead><tr className="border-b border-line text-fg-muted">{['Car', 'Year', ...PAPER_KINDS.map((k) => PAPER[k])].map((h) => <th key={h} scope="col" className="py-3 pr-4 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{cars.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="py-1 pr-4 font-semibold whitespace-nowrap"><button type="button" className="min-h-[44px] hover:underline underline-offset-4" onClick={() => setCar({ id: c.id })}>{c.plate}</button></th>
                  <td className={`pr-4 tabular-nums ${c.year ? '' : 'text-danger'}`}>{c.year ?? 'Not set'}</td>
                  {PAPER_KINDS.map((k) => { const t = cellText(c.cells[k], b.today); return <td key={k} className="pr-4"><button type="button" className={`min-h-[44px] text-left hover:underline underline-offset-4 ${t.tone}`} aria-label={`${c.plate}, ${PAPER[k]}: ${t.text}`} onClick={() => setCar({ id: c.id, kind: c.cells[k].docs.length ? undefined : k })}>{t.text}{k === 'vehicle_yellow_card' && !c.tax && <span className="block text-[13px] text-fg-muted">No tax number</span>}</button></td>; })}
                </tr>))}</tbody>
            </table>
          </div>
          <ul className="lg:hidden space-y-3">{cars.map((c) => (
            <li key={c.id}><button type="button" className="w-full text-left rounded-[14px] border border-line p-4 hover:bg-hover" onClick={() => setCar({ id: c.id })}>
              <span className="flex justify-between gap-4"><b>{c.plate}</b><span className={c.year ? 'text-fg-muted' : 'text-danger'}>{c.year ?? 'No year'}</span></span>
              {PAPER_KINDS.map((k) => { const t = cellText(c.cells[k], b.today); return <span key={k} className="mt-2 flex justify-between gap-4 text-[15px]"><span className="text-fg-muted">{PAPER[k]}</span><span className={`text-right ${t.tone}`}>{t.text}</span></span>; })}
            </button></li>))}</ul>
        </>) : (drivers.length === 0 ? <p className="py-6 text-fg-muted">{dFilter === 'confirm' ? 'Nothing to confirm.' : 'No driver here.'}</p> : (
          <ul className="divide-y divide-line border-y border-line">{drivers.map((d) => {
            const t = driverText(d), c = d.docs.find((x) => x.kind === 'driver_contract' && x.state !== 'returned'), l = d.docs.find((x) => x.kind === 'driver_termination_letter' && x.state !== 'returned');
            return (
              <li key={d.id}><button type="button" onClick={() => setDriver(d.id)} className="w-full text-left grid grid-cols-1 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-5 gap-y-1 py-3.5 px-1 rounded-[8px] hover:bg-hover">
                <span className="min-w-0"><b className="block truncate">{d.name}</b><span className="text-[14px] text-fg-muted">{d.left ? `Left${d.ended ? ` ${longDay(d.ended)}` : ''}` : d.car ?? 'No car'}</span></span>
                <span className="text-[15px]"><span className="text-fg-muted">Contract: </span>{c ? <>signed {longDay(c.date)}{(c.effective ?? c.period) && <span className="block text-[14px] text-fg-muted">starts {longDay((c.effective ?? c.period)!)}</span>}</> : 'none'}</span>
                <span className="text-[15px]">{d.left && <><span className="text-fg-muted">Letter: </span>{l ? <>{longDay(l.date)}{l.effective && <span className="block text-[14px] text-fg-muted">last day {longDay(l.effective)}</span>}</> : 'none'}</>}</span>
                <span className={`text-[15px] ${t.tone}`}>{t.text}{t.text === 'Missing' && d.needs ? `: ${DRIVER_PAPER[d.needs].toLowerCase()}` : ''}</span>
              </button></li>
            );
          })}</ul>
        ))}
      </div>
      {picked && <CarPapers key={picked.id} car={picked} start={car?.kind} today={b.today} onClose={() => setCar(null)} />}
      {person && <DriverPapers driver={person} today={b.today} canCheck={b.can_check} canAny={a.isMd} onClose={() => setDriver(null)} />}
    </SimplePage>
  );
}
