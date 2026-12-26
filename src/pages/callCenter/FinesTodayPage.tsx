import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCar, DriverOfFine, fineLine, WhoPaid, whoPays } from '../../components/finesPapers/CheckCar';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { dayText } from '../../lib/fleetMoney';
import { kFormat } from '../../lib/kigali';
import { BoardFine, FineCar, seesPapers, useFineBoard, useRefreshFines } from '../../lib/finesPapers';
import { useAccess } from '../../os/access';
import { rwf } from '../../ui/kit';
import { GreenPanel, PanelRow, simpleButton, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';

const s = (n: number) => (n === 1 ? '' : 's');
const sum = (l: BoardFine[]) => l.reduce((n, f) => n + f.amount, 0);
const said = (c: FineCar) => {
  const k = c.check;
  if (!k) return 'Not checked yet';
  if (k.result === 'none') return 'No fine';
  if (k.result === 'same') return 'Same as before';
  if (k.result === 'cant') return `Can’t check: ${k.reason}`;
  return [k.new && `${k.new} new`, k.cleared && `${k.cleared} cleared`].filter(Boolean).join(', ');
};

/** Every car, every day: what the website shows (MD, 26 Dec 2026). */
export default function FinesTodayPage() {
  const a = useAccess();
  const q = useFineBoard();
  const refresh = useRefreshFines();
  const [car, setCar] = useState<string | null>(null);
  const [run, setRun] = useState(false); // one car after the other
  const [open, setOpen] = useState<string | null>(null);
  const [naming, setNaming] = useState<BoardFine | null>(null);
  const [paying, setPaying] = useState<BoardFine | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const b = q.data;
  if (!b) return <SimplePage over="Fines" title="Fines today">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;

  const act = async (key: string, fn: string, args: Record<string, unknown>) => {
    setBusy(key); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    if (e) setError(errorText(e, 'It was not saved. Try again.')); else await refresh();
    setBusy('');
    return !e;
  };
  const todo = b.cars.filter((c) => !c.check), done = b.cars.length - todo.length;
  const live = b.fines.filter((f) => !f.cleared);
  const of = (id: string) => live.filter((f) => f.car === id);
  const unknown = live.filter((f) => f.unknown);
  const unsettled = b.fines.filter((f) => f.cleared && !f.paid_by && f.driver && f.left > 0);
  const news = b.cars.reduce((n, c) => n + (c.check?.new ?? 0), 0), cleared = b.cars.reduce((n, c) => n + (c.check?.cleared ?? 0), 0);
  const drivers = [...live.reduce((m, f) => m.set(whoPays(b, f), [...(m.get(whoPays(b, f)) ?? []), f]), new Map<string, BoardFine[]>())].sort((x, y) => sum(y[1]) - sum(x[1]));
  const next = (after?: string) => { const l = todo.filter((c) => c.id !== after); setCar(l[0]?.id ?? null); if (!l.length) setRun(false); };
  const current = b.cars.find((c) => c.id === car);
  const head = a.isMd || a.duties.has('route_call_center');

  return (
    <SimplePage over={`${kFormat(Date.now(), 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Traffic fines of every car.`}
      title={b.sent_at ? `All ${b.cars.length} cars checked. The report is sent.` : done === 0 ? `${b.cars.length} cars to check today` : todo.length ? `${done} of ${b.cars.length} cars checked` : `All ${b.cars.length} cars checked. Send the report.`}>
      {error && <p role="alert" className="-mt-6 text-danger">{error}</p>}
      <SimpleTop>
        <div className="space-y-6">
          {b.can_write && !b.sent_at && (todo.length > 0 ? (
            <div>
              <button type="button" className="btn-primary min-h-[52px] px-7 text-[17px]" onClick={() => { setRun(true); next(); }}>{done ? 'Go on with the check' : 'Start today’s check'}</button>
              <p className="mt-2 text-fg-muted">Open the police fines website next to this page. The cars come one by one.</p>
            </div>
          ) : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act('send', 'send_fine_report', { p_note: note }); }}>
              <label className="block font-medium" htmlFor="fine-note">Something to add? (optional)</label>
              <textarea id="fine-note" className="input min-h-[80px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              <button type="submit" disabled={!!busy} className="btn-primary min-h-[52px] px-7 text-[17px]">{busy === 'send' ? 'Sending' : 'Send today’s report'}</button>
              <p className="text-[14px] text-fg-muted">It goes to Placide, the head of the Call Center and Administration. The numbers are already in it.</p>
            </form>
          ))}
          {b.sent_at && <p className="text-fg-muted">Sent at {kFormat(b.sent_at, 'en-GB', { hour: '2-digit', minute: '2-digit' })}. Changing an answer below takes the report back, so send it again after.</p>}
          {!b.can_write && !b.sent_at && <p className="text-fg-muted">{done ? 'The check is going on.' : 'Nobody has started the check yet today.'}</p>}
          {(unknown.length > 0 && b.can_write || unsettled.length > 0 && b.can_settle) && (
            <SimpleSection title="To finish">
              <ul className="divide-y divide-line border-b border-line">
                {b.can_write && unknown.map((f) => <Row key={f.id} f={f} plate={b.cars.find((c) => c.id === f.car)?.plate} button="Who drove?" onClick={() => setNaming(f)} />)}
                {b.can_settle && unsettled.map((f) => <Row key={f.id} f={f} plate={b.cars.find((c) => c.id === f.car)?.plate} who={whoPays(b, f)} button="Who paid?" onClick={() => setPaying(f)} />)}
              </ul>
            </SimpleSection>
          )}
        </div>
        <GreenPanel label="Fines not paid yet" value={rwf(sum(live))}>
          <div className="mt-6">
            <PanelRow label="Fines" value={live.length} />
            <PanelRow label="Cars with a fine" value={new Set(live.map((f) => f.car)).size} />
            <PanelRow label="New today" value={news} />
            <PanelRow label="Cleared today" value={cleared} />
            {seesPapers(a) && <PanelRow label="Car and driver papers" value="Open" to="/call-center/papers" />}
          </div>
        </GreenPanel>
      </SimpleTop>

      <SimpleSection title="Every car">
        <ul className="divide-y divide-line border-b border-line">
          {b.cars.map((c) => {
            const l = of(c.id), now = b.people.filter((p) => p.car === c.id && !p.left);
            return (
              <li key={c.id}>
                <button type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="w-full text-left grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)_150px] items-center gap-x-5 gap-y-1 py-3.5 hover:bg-hover rounded-[8px] px-1">
                  <b>{c.plate}</b>
                  <span className="order-3 md:order-none col-span-2 md:col-span-1 text-fg-muted truncate">{now.map((p) => p.name).join(', ') || (c.company ? `With ${c.company}` : 'No driver')}</span>
                  <span className={`order-4 md:order-none col-span-2 md:col-span-1 text-[15px] ${c.check?.result === 'cant' || c.check?.new ? 'text-danger' : c.check ? 'text-success' : 'text-fg-muted'}`}>{said(c)}</span>
                  <span className={`text-right tabular-nums ${l.length ? 'font-semibold' : 'text-fg-muted'}`}>{l.length ? <>{rwf(sum(l))}<span className="block text-[13px] font-normal text-fg-muted">{l.length} fine{s(l.length)}</span></> : 'None'}</span>
                </button>
                {open === c.id && (
                  <div className="pb-5 pl-1 space-y-3">
                    {[...l, ...b.fines.filter((f) => f.car === c.id && f.cleared)].map((f) => (
                      <div key={f.id} className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <p className={`flex-1 min-w-[220px] ${f.cleared ? 'text-fg-muted' : ''}`}><b className="tabular-nums">{rwf(f.amount)}</b>, {whoPays(b, f)}<span className="block text-[14px] text-fg-muted">{fineLine(f)}{f.cleared ? `. Cleared ${dayText(f.cleared)}${f.paid_by ? `, paid by ${f.paid_by === 'driver' ? 'the driver' : 'Kivu Ride'}` : ''}` : ''}</span></p>
                        {b.can_write && !f.cleared && (!f.confirmed || a.isMd) && <button type="button" className={simpleButton} onClick={() => setNaming(f)}>{f.unknown ? 'Who drove?' : 'Change the driver'}</button>}
                      </div>
                    ))}
                    <p className="text-[14px] text-fg-muted">{c.last ? `Last checked before today: ${dayText(c.last)}.` : 'Not checked before today.'}</p>
                    <div className="flex flex-wrap gap-3">
                      {b.can_write && (c.check
                        ? <button type="button" disabled={!!busy} className={simpleButton} onClick={() => void act(c.id, 'undo_fine_check', { p_vehicle: c.id }).then((ok) => { if (ok) { setRun(false); setCar(c.id); } })}>Change today’s answer</button>
                        : <button type="button" className={simpleButton} onClick={() => { setRun(false); setCar(c.id); }}>Check this car</button>)}
                      {a.in('fleet', 'finance') && <Link to={`/fleet/cars/${c.id}`} className={simpleButton}>Open the car</Link>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </SimpleSection>

      {drivers.length > 0 && <SimpleSection title="Who has to pay">
        <ul className="divide-y divide-line border-b border-line">{drivers.map(([name, l]) => <li key={name} className="flex justify-between gap-6 py-3.5"><span><span className="font-medium">{name}</span><span className="block text-[14px] text-fg-muted">{l.length} fine{s(l.length)}: {[...new Set(l.map((f) => b.cars.find((c) => c.id === f.car)?.plate))].join(', ')}</span></span><b className="tabular-nums">{rwf(sum(l))}</b></li>)}</ul>
      </SimpleSection>}

      {b.days.length > 0 && <SimpleSection title="Days before">
        <ul className="divide-y divide-line border-b border-line">{b.days.map((d) => (
          <li key={d.day} className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3">
            <span className="font-medium w-[110px]">{dayText(d.day)}</span>
            <span className={`flex-1 min-w-[200px] text-[15px] ${d.shift && !d.busy && !d.answered ? 'text-danger' : 'text-fg-muted'}`}>{d.answered ? `${d.answered} of ${b.cars.length} cars. ${d.new} new, ${d.cleared} cleared${d.cant ? `, ${d.cant} not possible` : ''}${d.sent_at ? '' : '. No report'}` : d.shift ? 'No car checked' : 'No shift'}{d.busy ? '. Busy shift, it does not count' : ''}</span>
            {head && d.shift && <button type="button" disabled={!!busy} className="link min-h-[44px]" onClick={() => void act(d.day, 'mark_busy_day', { p_day: d.day, p_busy: !d.busy })}>{d.busy ? 'Count it again' : 'It was a busy shift'}</button>}
          </li>))}</ul>
      </SimpleSection>}

      {current && !current.check && <CheckCar key={current.id} board={b} car={current} left={todo.length} onClose={() => { setCar(null); setRun(false); }} onSaved={() => (run ? next(current.id) : setCar(null))} />}
      {naming && <DriverOfFine board={b} fine={naming} onClose={() => setNaming(null)} />}
      {paying && <WhoPaid board={b} fine={paying} onClose={() => setPaying(null)} />}
    </SimplePage>
  );
}

function Row({ f, plate, who, button, onClick }: { f: BoardFine; plate?: string; who?: string; button: string; onClick: () => void }) {
  return (
    <li className="flex items-center gap-4 py-4">
      <p className="flex-1 min-w-0"><span className="font-medium">{plate}, {rwf(f.amount)}</span><span className="block text-[14px] text-fg-muted">{fineLine(f)}{who ? `. ${who}` : ''}</span></p>
      <button type="button" className={simpleButton} onClick={onClick} aria-label={`${button} ${plate}, ${rwf(f.amount)}`}>{button}</button>
    </li>
  );
}
