import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Phone } from 'lucide-react';
import { useAccess } from '../../os/access';
import DateInput from '../../components/DateInput';
import Modal from '../../components/Modal';
import { supabase } from '../../lib/supabase';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { errorText } from '../../lib/checkIns';
import { AppDay, ASK_REASON, AskReason, Flag, FLAG_ACTION, FLAG_KIND, FLAG_STEP, FlagKind, FlagStep, under, useAppDays, useCcSettings, useFlags } from '../../lib/driverFlags';
import { Label, rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

const d1 = (d: string) => kFormat(d.length === 10 ? `${d}T12:00:00Z` : d, 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
interface Act { key: string; label: string; ask: string; date?: string; danger?: boolean }

export default function DriverFollowUpPage() {
  const a = useAccess();
  const qc = useQueryClient();
  const people = useCallCenterPeople();
  const today = kigaliToday();
  const [day, setDay] = useState(shiftDay(today, -1));
  const week = useAppDays(shiftDay(today, -7), today);
  const flags = useFlags();
  const settings = useCcSettings();
  const [call, setCall] = useState<AppDay | null>(null);
  const [move, setMove] = useState<{ flag: Flag; act: Act } | null>(null);
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['driver-flags'] }), qc.invalidateQueries({ queryKey: ['driver-app-days'] }), qc.invalidateQueries({ queryKey: ['cc-settings'] })]);

  const head = a.duties.has('route_call_center'), help = a.duties.has('driver_success'), placide = a.duties.has('car_recovery');
  const agent = a.isMd || a.dept === 'call_center';
  const rows = (week.data ?? []).filter((x) => x.day === day);
  const low = rows.filter(under);
  const from = settings.data?.app_money_from ?? null;
  const started = !!from && from <= today;
  const lowDays = (id: string) => (week.data ?? []).filter((x) => x.driver_id === id && x.day < today && under(x)).length;
  const target = rows[0]?.target ?? 22500;

  const actions = (f: Flag): Act[] => [
    ...(f.step === 'help' && (a.isMd || head || help) ? [
      { key: 'plan', label: f.plan_until ? 'Change the plan' : 'Agree a plan', ask: 'What did you agree with the driver?', date: 'Until which day?' },
      { key: 'improved', label: 'It got better', ask: 'What changed?' },
      { key: 'to_check', label: 'Send to the head', ask: 'Why is help not enough?' }] : []),
    ...(f.step === 'check' && (a.isMd || head) ? [
      { key: 'to_placide', label: 'Send to Placide', ask: 'Why should Placide act? Was it the driver, or did we send too few trips?' },
      { key: 'more_time', label: 'Give more time', ask: 'Why more time?', date: 'Until which day?' },
      { key: 'improved', label: 'Close it', ask: 'Why is it settled?' }] : []),
    ...(f.step === 'placide' && (a.isMd || placide) ? [
      { key: 'continue', label: 'The driver continues', ask: 'What did you agree?' },
      { key: 'warning', label: 'Last warning', ask: 'What did you tell the driver?' },
      f.kind === 'app_money' && !a.isMd && !f.log.some((l) => l.action === 'approved') ? { key: 'ask_md', label: 'Ask to take the car', ask: 'Why should the car be taken?' } : { key: 'car_taken', label: 'The car is taken', ask: 'When and how was it taken? What condition is the car in?', danger: true }] : []),
    ...(f.step === 'approve' && a.isMd ? [
      { key: 'approved', label: 'Yes, take the car', ask: 'Anything Placide should know? (optional)', danger: true },
      { key: 'refused', label: 'No', ask: 'What should Placide do instead?' }] : []),
  ];
  const open = (flags.data ?? []).filter((f) => f.step !== 'closed');
  const order: FlagStep[] = ['approve', 'placide', 'check', 'help'];
  const yours = open.filter((f) => actions(f).length && !(a.isMd && f.step !== 'approve'));

  return (
    <SimplePage over={`Our drivers: ${rwf(target)} a day should come from trips in the app`} title={week.data ? (yours.length ? `${yours.length} driver${yours.length === 1 ? ' needs' : 's need'} your decision` : low.length ? `${low.length} of ${rows.filter((x) => !x.excused).length} drivers were under on ${d1(day)}` : 'Every driver reached it') : 'Counting the trips'}>
      {(week.error || flags.error) && <p role="alert" className="text-danger">Some of this page could not be loaded. Reload in a moment.</p>}
      {!started && settings.data !== undefined && (
        <div className="-mt-6 flex flex-wrap items-center gap-4 rounded-[14px] bg-inset px-5 py-4">
          <p className="flex-1 min-w-[240px]">{from ? `The rule starts on ${d1(from)}.` : 'The rule has not started.'} <span className="text-fg-muted">The numbers show already, but nobody is flagged for them until it starts. Tell every driver first.</span></p>
          {a.isMd && <button type="button" className={simpleButton} onClick={() => setStarting(true)}>{from ? 'Change the day' : 'Choose the first day'}</button>}
        </div>
      )}

      <SimpleSection title="Flagged drivers" right={(agent || placide || a.in('fleet')) && <button type="button" className={simpleButton} onClick={() => setAdding(true)}>Flag a driver</button>}>
        {flags.isLoading ? <div className="h-24 skeleton rounded-[10px]" /> : open.length === 0 ? <p className="py-4 text-fg-muted">No driver is flagged.</p> : (
          <ul className="divide-y divide-line border-b border-line">
            {[...open].sort((x, y) => order.indexOf(x.step) - order.indexOf(y.step)).map((f) => (
              <li key={f.id} className="py-5">
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
                  <div className="min-w-0"><p className="font-semibold">{f.driver?.full_name.trim()} <span className="font-normal text-fg-muted">{f.vehicle?.plate_number}</span></p><p className="text-fg-muted">{FLAG_KIND[f.kind]}</p></div>
                  <Label tone={f.step === 'help' ? 'neutral' : f.step === 'check' ? 'attention' : 'danger'}>{FLAG_STEP[f.step]}</Label>
                </div>
                {f.plan_until && <p className="mt-1 text-[14px] text-fg-muted">{f.step === 'help' ? 'Plan until' : 'Answer by'} {d1(f.plan_until)}{f.plan_until < today && <b className="text-danger"> (late)</b>}</p>}
                <ol className="mt-2 space-y-1 text-[14px]">
                  {[...f.log].sort((x, y) => x.at.localeCompare(y.at)).slice(-4).map((l) => <li key={l.id}><span className="text-fg-muted">{d1(l.at)}, {l.by_id ? people.name(l.by_id) : 'Kivu Daily'}:</span> {FLAG_ACTION[l.action] ?? l.action}{l.note ? `. ${l.note}` : ''}</li>)}
                </ol>
                <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                  {f.driver?.phone && <a href={`tel:${f.driver.phone}`} className={`${simpleButton} gap-2`}><Phone size={15} /> Call</a>}
                  {actions(f).map((x) => <button key={x.key} type="button" className={simpleButton} onClick={() => setMove({ flag: f, act: x })}>{x.label}</button>)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SimpleSection>

      <SimpleSection title="Money from the app, day by day" right={
        <div className="flex gap-1 flex-wrap" role="group" aria-label="Day">{Array.from({ length: 7 }, (_, i) => shiftDay(today, -i)).map((x) => <button key={x} type="button" aria-pressed={x === day} onClick={() => setDay(x)} className={`min-h-[44px] px-3 rounded-[10px] text-[14px] ${x === day ? 'bg-accent-muted font-semibold' : 'text-fg-muted hover:bg-hover'}`}>{x === today ? 'Today' : kFormat(`${x}T12:00:00Z`, 'en-GB', { weekday: 'short', day: 'numeric' })}</button>)}</div>}>
        {week.isLoading ? <div className="h-60 skeleton rounded-[10px]" /> : (
          <ul className="divide-y divide-line border-b border-line">
            {rows.map((x) => (
              <li key={x.driver_id} className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_130px] items-center gap-x-6 gap-y-1.5 py-4">
                <div className="min-w-0"><p className="font-semibold">{x.full_name}</p><p className="text-[14px] text-fg-muted">{x.plate}. {lowDays(x.driver_id)} day{lowDays(x.driver_id) === 1 ? '' : 's'} under this week</p></div>
                <div className="text-right md:text-left"><p className={`tabular-nums font-semibold ${under(x) ? 'text-danger' : ''}`}>{rwf(Number(x.fares))}</p><p className="text-[14px] text-fg-muted">{x.trips} trip{x.trips === 1 ? '' : 's'}. Offered {x.offered}, took {x.accepted}</p></div>
                <p className="col-span-2 md:col-span-1 text-[14px] text-fg-muted">{x.excused ?? (x.call_reason ? `${ASK_REASON[x.call_reason]}${x.call_note ? `: ${x.call_note}` : ''} (${x.called_by ? people.name(x.called_by) : ''})` : started && day >= from! && under(x) && day < today ? 'Nobody has asked yet' : '')}</p>
                <div className="col-span-2 md:col-span-1 md:text-right">{agent && started && day >= from! && under(x) && day < today && <button type="button" className={simpleButton} onClick={() => setCall(x)}>{x.call_reason ? 'Change' : 'Ask why'}</button>}</div>
              </li>
            ))}
            {rows.length === 0 && <li className="py-4 text-fg-muted">No driver had a car that day.</li>}
          </ul>
        )}
      </SimpleSection>

      {(flags.data ?? []).some((f) => f.step === 'closed') && (
        <SimpleSection title="Closed lately"><ul className="divide-y divide-line border-b border-line">{(flags.data ?? []).filter((f) => f.step === 'closed').slice(0, 10).map((f) => <li key={f.id} className="flex flex-wrap gap-x-6 gap-y-1 py-3"><span className="font-medium flex-1 min-w-[180px]">{f.driver?.full_name.trim()}</span><span className="text-fg-muted">{FLAG_ACTION[f.outcome ?? ''] ?? 'Closed'}, {d1(f.closed_at ?? f.moved_at)}</span></li>)}</ul></SimpleSection>
      )}

      {call && <AskWhy row={call} onClose={() => setCall(null)} onSaved={refresh} />}
      {move && <MoveFlag flag={move.flag} act={move.act} onClose={() => setMove(null)} onSaved={refresh} />}
      {adding && <AddFlag onClose={() => setAdding(false)} onSaved={refresh} />}
      {starting && <StartRule current={from} onClose={() => setStarting(false)} onSaved={refresh} />}
    </SimplePage>
  );
}

function useSave(onSaved: () => Promise<unknown>, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    if (e) { setBusy(false); setError(errorText(e, 'It was not saved. Try again.')); return; }
    await onSaved(); onClose();
  };
  return { busy, error, save };
}
const Foot = ({ busy, disabled, label, onClose, error }: { busy: boolean; disabled: boolean; label: string; onClose: () => void; error: string }) => (
  <>{error && <p role="alert" className="text-danger mt-3">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary min-h-[44px] disabled:opacity-50" disabled={busy || disabled}>{busy ? 'Saving' : label}</button></div></>
);

function AskWhy({ row, onClose, onSaved }: { row: AppDay; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [reason, setReason] = useState<AskReason | ''>(row.call_reason ?? '');
  const [note, setNote] = useState(row.call_note ?? '');
  const { busy, error, save } = useSave(onSaved, onClose);
  return (
    <Modal open onClose={onClose} title={`Call ${row.full_name}`} subtitle={`${d1(row.day)}: ${rwf(Number(row.fares))} from the app, of ${rwf(Number(row.target))}`}>
      <form onSubmit={(e) => { e.preventDefault(); void save('save_driver_app_call', { p_driver: row.driver_id, p_day: row.day, p_reason: reason, p_note: note }); }}>
        <p className="mb-4 text-fg-muted">Be friendly. Ask what happened and how you can help. This is not a warning, and it is not about deposits.</p>
        {row.phone && <a href={`tel:${row.phone}`} className={`${simpleButton} gap-2 mb-5`}><Phone size={15} /> {row.phone}</a>}
        <fieldset><legend className="font-medium mb-2">What happened?</legend>
          {(Object.keys(ASK_REASON) as AskReason[]).map((k) => <label key={k} className="flex items-center gap-3 min-h-[44px]"><input type="radio" name="reason" checked={reason === k} onChange={() => setReason(k)} /> {ASK_REASON[k]}</label>)}</fieldset>
        <label htmlFor="ask-note" className="block font-medium mt-4 mb-1.5">What did they say?{reason === 'other' ? '' : ' (optional)'}</label>
        <textarea id="ask-note" rows={3} maxLength={500} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        <Foot busy={busy} disabled={!reason || (reason === 'other' && note.trim().length < 3)} label="Save" onClose={onClose} error={error} />
      </form>
    </Modal>
  );
}

function MoveFlag({ flag, act, onClose, onSaved }: { flag: Flag; act: Act; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [note, setNote] = useState('');
  const [until, setUntil] = useState(shiftDay(kigaliToday(), 4));
  const { busy, error, save } = useSave(onSaved, onClose);
  return (
    <Modal open onClose={onClose} title={act.label} subtitle={`${flag.driver?.full_name.trim()}, ${flag.vehicle?.plate_number ?? 'no car'}`}>
      <form onSubmit={(e) => { e.preventDefault(); void save('move_driver_flag', { p_flag: flag.id, p_action: act.key, p_note: note.trim() || (act.key === 'approved' ? 'Yes, take the car' : ''), p_until: act.date ? until : null }); }}>
        <label htmlFor="flag-note" className="block font-medium mb-1.5">{act.ask}</label>
        <textarea id="flag-note" autoFocus rows={4} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        {act.date && <><p className="font-medium mt-4 mb-1.5">{act.date}</p><DateInput value={until} onChange={setUntil} /></>}
        <Foot busy={busy} disabled={act.key !== 'approved' && note.trim().length < 5} label={act.label} onClose={onClose} error={error} />
      </form>
    </Modal>
  );
}

function AddFlag({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<unknown> }) {
  const today = kigaliToday();
  const drivers = useAppDays(shiftDay(today, -7), today).data ?? [];
  const list = [...new Map(drivers.map((x) => [x.driver_id, x])).values()].sort((x, y) => x.full_name.localeCompare(y.full_name));
  const [driver, setDriver] = useState(''); const [kind, setKind] = useState<FlagKind | ''>(''); const [note, setNote] = useState('');
  const { busy, error, save } = useSave(onSaved, onClose);
  return (
    <Modal open onClose={onClose} title="Flag a driver">
      <form onSubmit={(e) => { e.preventDefault(); void save('flag_driver', { p_driver: driver, p_kind: kind, p_note: note }); }}>
        <label htmlFor="fd" className="block font-medium mb-1.5">Driver</label>
        <select id="fd" className="input" value={driver} onChange={(e) => setDriver(e.target.value)}><option value="">Choose</option>{list.map((x) => <option key={x.driver_id} value={x.driver_id}>{x.full_name}, {x.plate}</option>)}</select>
        <fieldset className="mt-4"><legend className="font-medium mb-1">Why?</legend>{(Object.keys(FLAG_KIND) as FlagKind[]).map((k) => <label key={k} className="flex items-center gap-3 min-h-[44px]"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {FLAG_KIND[k]}</label>)}</fieldset>
        {(kind === 'accident' || kind === 'not_found') && <p className="mt-2 text-attention">This goes straight to Placide, the head and Administration. Call Placide now as well.</p>}
        <label htmlFor="fn" className="block font-medium mt-4 mb-1.5">What happened?</label>
        <textarea id="fn" rows={4} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        <Foot busy={busy} disabled={!driver || !kind || note.trim().length < 5} label="Flag the driver" onClose={onClose} error={error} />
      </form>
    </Modal>
  );
}

function StartRule({ current, onClose, onSaved }: { current: string | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [day, setDay] = useState(current ?? shiftDay(kigaliToday(), 1));
  const { busy, error, save } = useSave(onSaved, onClose);
  return (
    <Modal open onClose={onClose} title="When does the rule start?">
      <form onSubmit={(e) => { e.preventDefault(); void save('start_app_money_rule', { p_from: day }); }}>
        <p className="mb-4 text-fg-muted">From this day, a driver with three days under in a week is flagged by the system. Every driver should know the rule before it starts.</p>
        <p className="font-medium mb-1.5">First day</p><DateInput value={day} onChange={setDay} />
        <Foot busy={busy} disabled={!day} label="Save the day" onClose={onClose} error={error} />
      </form>
    </Modal>
  );
}
