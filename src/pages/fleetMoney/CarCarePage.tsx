import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Modal from '../../components/Modal';
import ExpenseModal from '../../components/fleetMoney/ExpenseModal';
import { CheckModal, HandoverModal, RepairEnd, RepairModal } from '../../components/fleetMoney/CarForms';
import { AddLegalDocModal } from '../../components/legal/LegalDocFields';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { useAccess } from '../../os/access';
import { cardState, CarCard, IDLE_LABEL, useCarCards } from '../../lib/carCards';
import { CHECK_LINES, checksToday, daysTo, Handover, HANDOVER_PAPERS, missingForms, Paper, paperName, papersSoon, Repair, toCheck, useCarCare } from '../../lib/carCare';
import { dayText, fleetMoney, openProof, useCarsAndDrivers, useRefreshMoney, useSuppliers } from '../../lib/fleetMoney';
import { kigaliToday } from '../../lib/kigali';
import { sundayOf } from '../../lib/recovery';
import { Label } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

type Act = { k: 'check'; c: CarCard } | { k: 'handover'; car?: string; driver?: string } | { k: 'repair'; car?: string; what?: string } | { k: 'back' | 'longer'; r: Repair } | { k: 'cost'; r: Repair } | { k: 'paper'; p: Paper } | { k: 'see'; h: Handover } | null;
export const paperText = (p: Paper) => { const n = daysTo(p.ends_on!); return n < 0 ? `ended on ${dayText(p.ends_on!)}` : n === 0 ? 'ends today' : `ends in ${n} day${n === 1 ? '' : 's'}`; };

/** Every car once a week, every handover with photos, every repair with a day to come back. */
export default function CarCarePage() {
  const a = useAccess();
  const money = fleetMoney(a);
  const [params, setParams] = useSearchParams();
  const today = kigaliToday();
  const cards = useCarCards();
  const care = useCarCare();
  const { data: fleet } = useCarsAndDrivers();
  const { data: suppliers = [] } = useSuppliers(money);
  const refresh = useRefreshMoney();
  const [act, setActRaw] = useState<Act>(params.get('do') === 'handover' ? { k: 'handover' } : params.get('do') === 'repair' ? { k: 'repair' } : null);
  const setAct = (x: Act) => { setActRaw(x); if (!x && params.get('do')) setParams({}, { replace: true }); };
  const cars = cards.data ?? [];
  const plate = (id: string) => cars.find((c) => c.id === id)?.plate ?? 'A car';
  const driver = (id: string | null) => fleet?.drivers.find((d) => d.id === id)?.full_name.trim() ?? 'a driver';
  const d = care.data;
  const left = d ? toCheck(cars, d.checks, today) : [];
  const doneToday = d ? d.checks.filter((c) => c.day === today).length : 0;
  const now = checksToday(left.length, doneToday, today);
  const open = d?.repairs.filter((r) => !r.out_on) ?? [];
  const soon = d ? papersSoon(d.papers, today) : [];
  const noDate = d?.papers.filter((p) => p.kind === 'insurance' && !p.ends_on) ?? [];
  const forms = d ? missingForms(d) : [];
  const stopped = cars.filter((c) => ['stopped', 'no_driver'].includes(cardState(c)) && !open.some((r) => r.vehicle_id === c.id));
  return (
    <SimplePage over="Our cars" title={!d || cards.isLoading ? 'Looking after the cars' : left.length ? `${cars.length - left.length} of ${cars.length} cars checked this week` : 'Every car is checked this week'}>
      <div className="-mt-6 flex flex-wrap gap-3">
        <button type="button" className={simpleButton} onClick={() => setAct({ k: 'handover' })}>Hand over a car</button>
        <button type="button" className={simpleButton} onClick={() => setAct({ k: 'repair' })}>Send to the garage</button>
      </div>
      {care.error || cards.error ? <NotLoaded /> : !d || cards.isLoading ? <Loading /> : <>
        {forms.length > 0 && <SimpleSection title="Handover form missing"><ul className="divide-y divide-line border-b border-line">{forms.map((x) => (
          <li key={`${x.vehicle_id}${x.driver_id}`} className="flex items-center gap-4 py-4"><p className="flex-1 font-medium">{driver(x.driver_id)} got {plate(x.vehicle_id)} on {dayText(x.from_date)}</p><button type="button" className={simpleButton} onClick={() => setAct({ k: 'handover', car: x.vehicle_id, driver: x.driver_id })}>Fill it in</button></li>))}</ul></SimpleSection>}

        <SimpleSection title={now ? `Check ${now} car${now === 1 ? '' : 's'} today` : left.length ? 'Enough for today' : 'Weekly check'}>
          <ul className="divide-y divide-line border-b border-line">
            {left.map((c, i) => { const last = d.checks.find((x) => x.vehicle_id === c.id); return (
              <li key={c.id} className="flex items-center gap-4 py-3"><p className="flex-1 min-w-0"><span className={i < now ? 'font-semibold' : 'font-medium'}>{c.plate}</span><span className="block text-[14px] text-fg-muted">{c.drivers.map((x) => x.name.trim()).join(', ') || c.company || 'No driver'}. {last ? `Last check ${dayText(last.day)}` : 'Never checked'}</span></p><button type="button" className={simpleButton} onClick={() => setAct({ k: 'check', c })}>Check</button></li>); })}
            {!left.length && <li className="py-4 text-fg-muted">Done. The list starts again on Sunday.</li>}
          </ul>
        </SimpleSection>

        <SimpleSection title="Being repaired"><ul className="divide-y divide-line border-b border-line">
          {open.map((r) => { const late = r.due_on < today; const sup = suppliers.find((s) => s.id === r.supplier_id); return (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"><div className="flex-1 min-w-[230px]"><p className="font-medium">{plate(r.vehicle_id)}: {r.what}</p><p className={`text-[14px] ${late ? 'text-danger font-medium' : 'text-fg-muted'}`}>{late ? 'Should be back since' : 'Back on'} {dayText(r.due_on)}{r.first_due_on !== r.due_on ? ` (first said ${dayText(r.first_due_on)}: ${r.moved_reason})` : ''}{sup ? `. ${sup.name}` : ''}{r.stopped ? '' : '. The car still works'}</p></div>
              {money && <button type="button" className="min-h-[44px] px-2 link" onClick={() => setAct({ k: 'cost', r })}>Record its cost</button>}
              <button type="button" className={simpleButton} onClick={() => setAct({ k: 'longer', r })}>Takes longer</button><button type="button" className={simpleButton} onClick={() => setAct({ k: 'back', r })}>It is back</button></li>); })}
          {stopped.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"><div className="flex-1 min-w-[230px]"><p className="font-medium">{c.plate}: {c.idle_reason ? IDLE_LABEL[c.idle_reason] ?? 'Stopped' : 'no driver'}</p><p className="text-[14px] text-danger">{c.idle_since ? `Since ${dayText(c.idle_since)}. ` : ''}{c.idle_reason && !['looking', 'fines', 'rest_day'].includes(c.idle_reason) ? 'No day to come back is written' : c.idle_note ?? 'Find a driver within three days'}</p></div>
            {c.idle_reason && ['garage', 'maintenance', 'battery', 'accident', 'other'].includes(c.idle_reason) ? <button type="button" className={simpleButton} onClick={() => setAct({ k: 'repair', car: c.id, what: c.idle_note ?? '' })}>Write the repair</button> : <Link className={simpleButton} to={`/fleet/cars/${c.id}`}>Open the car</Link>}</li>)}
          {!open.length && !stopped.length && <li className="py-4 text-fg-muted">Every car can work.</li>}</ul></SimpleSection>

        <SimpleSection title="Papers"><ul className="divide-y divide-line border-b border-line">
          {soon.map((p) => <li key={`${p.vehicle_id}${p.kind}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5"><p className="flex-1 min-w-[220px] font-medium">{p.plate}: {paperName[p.kind].toLowerCase()} <span className={daysTo(p.ends_on!) < 3 ? 'text-danger' : 'text-fg-muted font-normal'}>{paperText(p)}</span>{p.source === 'app' && <span className="block text-[14px] font-normal text-fg-muted">Date from the Kivu Ride app. No photo here yet</span>}</p><button type="button" className={simpleButton} onClick={() => setAct({ k: 'paper', p })}>Add the new one</button></li>)}
          {noDate.length > 0 && <li className="py-3.5 text-fg-muted">No insurance date at all: {noDate.map((p) => p.plate).join(', ')}. Add the paper of each car on its page.</li>}
          {!soon.length && !noDate.length && <li className="py-4 text-fg-muted">Nothing ends in the next 30 days.</li>}</ul>
          {soon.some((p) => p.kind === 'insurance' && daysTo(p.ends_on!) < 0) && <p className="mt-2 text-danger">A car whose insurance has ended must not drive.</p>}
        </SimpleSection>

        <SimpleSection title="Last handovers"><ul className="divide-y divide-line border-b border-line">{d.handovers.slice(0, 12).map((h) => (
          <li key={h.id}><button type="button" className="w-full text-left py-3.5 min-h-[44px] rounded-[8px] hover:bg-hover" onClick={() => setAct({ k: 'see', h })}><span className="font-medium">{plate(h.vehicle_id)} {h.kind === 'given' ? 'given to' : 'taken back from'} {driver(h.driver_id)}</span><span className="block text-[14px] text-fg-muted">{dayText(h.day)}, {h.km.toLocaleString('en-US')} km{h.damage ? `. ${h.damage}` : ''}</span></button></li>))}
          {!d.handovers.length && <li className="py-4 text-fg-muted">No form yet.</li>}</ul></SimpleSection>
        {d.checks.some((c) => c.day >= sundayOf(today)) && <SimpleSection title="Checked this week"><ul className="divide-y divide-line border-b border-line">{d.checks.filter((c) => c.day >= sundayOf(today)).map((c) => { const bad = CHECK_LINES.filter(([k]) => c.items[k] === 'problem'); return (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 py-3"><span className="flex-1 min-w-[200px] font-medium">{plate(c.vehicle_id)}<span className="block text-[14px] font-normal text-fg-muted">{dayText(c.day)}{c.note ? `. ${c.note}` : ''}</span></span>{c.photos.map((p, i) => <button key={p} type="button" className="min-h-[44px] px-2 link" onClick={() => void openProof(p)}>Photo {i + 1}</button>)}<Label tone={bad.length ? 'attention' : 'success'}>{bad.length ? bad.map(([, t]) => t).join(', ') : 'Good'}</Label></li>); })}</ul></SimpleSection>}
      </>}
      {act?.k === 'check' && <CheckModal vehicle={act.c.id} plate={act.c.plate} onClose={() => setAct(null)} onRepair={(what) => setAct({ k: 'repair', car: act.c.id, what })} />}
      {act?.k === 'handover' && <HandoverModal vehicle={act.car} driver={act.driver} onClose={() => setAct(null)} />}
      {act?.k === 'repair' && <RepairModal vehicle={act.car} what={act.what} onClose={() => { setAct(null); void cards.refetch(); }} />}
      {(act?.k === 'back' || act?.k === 'longer') && <RepairEnd r={act.r} plate={plate(act.r.vehicle_id)} mode={act.k} onClose={() => { setAct(null); void cards.refetch(); }} />}
      {act?.k === 'cost' && <ExpenseModal vehicle={act.r.vehicle_id} repair={act.r.id} supplier={act.r.supplier_id} service="garage" onClose={() => setAct(null)} />}
      {act?.k === 'paper' && <AddLegalDocModal kind={act.p.kind === 'insurance' ? 'vehicle_insurance' : act.p.kind === 'control' ? 'vehicle_control' : 'vehicle_rura_license'} vehicleId={act.p.vehicle_id} name={act.p.plate} onClose={() => setAct(null)} onSaved={() => void refresh()} />}
      {act?.k === 'see' && <Modal open onClose={() => setAct(null)} title={`${plate(act.h.vehicle_id)}, ${driver(act.h.driver_id)}`} subtitle={`${act.h.kind === 'given' ? 'Given' : 'Taken back'} on ${dayText(act.h.day)}`}>
        <div className="space-y-4 text-[16px]"><p>{act.h.km.toLocaleString('en-US')} km{act.h.battery !== null ? `, ${act.h.battery}% battery or fuel` : ''}</p><p>{act.h.damage ? `Damage: ${act.h.damage}` : 'No damage written.'}</p>
          <p>Papers inside: {HANDOVER_PAPERS.filter(([k]) => act.h.papers.includes(k)).map(([, t]) => t).join(', ') || 'none'}.</p><p>{act.h.driver_agrees ? 'The driver agreed.' : `The driver did not agree: ${act.h.driver_note}`}</p>
          <div className="flex flex-wrap gap-2">{act.h.photos.map((p, i) => <button key={p} type="button" className={simpleButton} onClick={() => void openProof(p)}>Photo {i + 1}</button>)}</div></div></Modal>}
    </SimplePage>
  );
}
