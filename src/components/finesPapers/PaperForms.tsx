import { useRef, useState } from 'react';
import { Camera, Check } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { DELIVERED_HOW } from '../../lib/legalDocs';
import { kFormat } from '../../lib/kigali';
import { paperState } from '../../lib/fineRules';
import { DRIVER_PAPER, DriverDoc, DriverPaperKind, openPaper, PAPER, PAPER_KINDS, PaperCar, PaperCell, PaperDriver, PaperKind, uploadPaper, useRefreshFines } from '../../lib/finesPapers';
import { Choice, digits, Field, Save } from '../fleetMoney/parts';
import { Label } from '../../ui/kit';
import { simpleButton } from '../../ui/simple';

export const longDay = (d: string) => kFormat(`${d.slice(0, 10)}T12:00:00Z`, 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const stateOf = (c: PaperCell, today: string) => paperState({ needed: c.needed, ends: c.docs[0]?.ends ?? null, has: c.docs.length > 0 }, today);
/** What a cell says, in words and not only in colour. */
export function cellText(c: PaperCell, today: string): { text: string; tone: string } {
  const ends = c.docs[0]?.ends;
  switch (stateOf(c, today)) {
    case 'not_needed': return { text: 'Not needed', tone: 'text-fg-muted' };
    case 'missing': return { text: c.known ? `No paper. Ends ${longDay(c.known)}` : 'Missing', tone: 'text-danger' };
    case 'ended': return { text: `Ended ${longDay(ends!)}`, tone: 'text-danger' };
    case 'soon': return { text: `Ends ${longDay(ends!)}`, tone: 'text-attention' };
    default: return { text: ends ? `Until ${longDay(ends)}` : 'On file', tone: 'text-success' };
  }
}

function useSave(done: () => void) {
  const refresh = useRefreshFines();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => PromiseLike<{ error: unknown }>) => {
    setBusy(true); setError('');
    try {
      const { error: e } = await work();
      if (e) throw e;
      await refresh(); done();
    } catch (e) { setError(errorText(e, 'It was not saved. Try again.')); }
    setBusy(false);
  };
  return { busy, error, run };
}

function FilePick({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <p className="font-medium mb-1.5">Photo or PDF of the paper</p>
      <button type="button" onClick={() => ref.current?.click()} className="min-h-[48px] max-w-full px-4 rounded-[10px] border border-dashed border-line-strong inline-flex items-center gap-2 text-[15px] hover:bg-hover">
        {file ? <Check size={17} className="shrink-0 text-success" /> : <Camera size={17} className="shrink-0" />}<span className="truncate">{file ? file.name : 'Take or choose it'}</span>
      </button>
      <input ref={ref} type="file" className="hidden" accept="image/*,application/pdf" aria-label="Photo or PDF of the paper" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </div>
  );
}

/** One car: its year, its tax number and its four papers, the old ones too. */
export function CarPapers({ car, today, start, onClose }: { car: PaperCar; today: string; start?: PaperKind; onClose: () => void }) {
  const [adding, setAdding] = useState<PaperKind | null>(start && stateOf(car.cells[start], today) !== 'not_needed' ? start : null);
  const [skipping, setSkipping] = useState<PaperKind | null>(null);
  const [why, setWhy] = useState('');
  const [year, setYear] = useState(car.year ? String(car.year) : '');
  const [tax, setTax] = useState(car.tax ?? '');
  const facts = useSave(() => undefined);
  const skip = useSave(() => { setSkipping(null); setWhy(''); });
  const same = year === String(car.year ?? '') && tax === (car.tax ?? '');
  const set = (p: Record<string, unknown>) => () => supabase.rpc('save_car_facts', { p_vehicle: car.id, p });
  if (adding) return <AddCarPaper car={car} kind={adding} today={today} onBack={() => setAdding(null)} onClose={onClose} />;
  return (
    <Modal open onClose={onClose} title={car.plate} subtitle={car.name || 'Car'} maxWidth="max-w-lg">
      <div className="space-y-7 text-[16px]">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void facts.run(set({ year, tax_number: tax })); }}>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Year the car was made" hint="A 2026 car needs no contrôle technique before 2028.">{(id) => <input id={id} inputMode="numeric" className="input tabular-nums" value={year} onChange={(e) => setYear(digits(e.target.value).slice(0, 4))} />}</Field>
            <Field label="Tax number" hint="9 numbers, on the yellow card.">{(id) => <input id={id} inputMode="numeric" className="input tabular-nums" value={tax} onChange={(e) => setTax(digits(e.target.value).slice(0, 9))} />}</Field>
          </div>
          {!same && <Save busy={facts.busy} error={facts.error} missing={tax && tax.length !== 9 ? 'The tax number has 9 numbers.' : year && year.length !== 4 ? 'The year has 4 numbers.' : ''}>Save</Save>}
        </form>
        <ul className="divide-y divide-line border-y border-line">
          {PAPER_KINDS.map((k) => {
            const c = car.cells[k], t = cellText(c, today);
            return (
              <li key={k} className="py-4 space-y-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex-1 min-w-[180px]"><p className="font-medium">{PAPER[k]}</p><p className={`text-[15px] ${t.tone}`}>{t.text}{!c.needed && c.why ? `: ${c.why}` : ''}</p></div>
                  <button type="button" className={simpleButton} onClick={() => setAdding(k)}>{c.docs.length ? 'Add the new one' : 'Add'}</button>
                </div>
                {c.docs.length > 0 && <ul className="space-y-1">{c.docs.map((d, i) => (
                  <li key={d.id}><button type="button" className="link min-h-[40px] text-left text-[15px]" onClick={() => void openPaper(d.path)}>{i ? 'Old: ' : 'Open: '}{d.ends ? `until ${longDay(d.ends)}` : `from ${longDay(d.date)}`}</button><span className="text-[14px] text-fg-muted">, added {longDay(d.at)}{d.by ? ` by ${d.by}` : ''}</span></li>))}</ul>}
                {skipping === k ? (
                  <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void skip.run(set({ kind: k, needed: false, why: why.trim() })); }}>
                    <Field label="Why does this car not need it?">{(id) => <input id={id} className="input" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
                    <Save busy={skip.busy} error={skip.error} missing={why.trim().length < 3 ? 'Write why.' : ''}>It does not need it</Save>
                  </form>
                ) : c.why ? <button type="button" disabled={skip.busy} className="link min-h-[40px] text-[15px]" onClick={() => void skip.run(set({ kind: k, needed: true }))}>It needs it after all</button>
                  : c.needed && !c.docs.length && <button type="button" className="min-h-[40px] text-[15px] text-fg-muted hover:underline underline-offset-4" onClick={() => { setSkipping(k); setWhy(''); }}>This car doesn’t need it</button>}
              </li>
            );
          })}
        </ul>
        {skip.error && !skipping && <p role="alert" className="text-danger">{skip.error}</p>}
      </div>
    </Modal>
  );
}

function AddCarPaper({ car, kind, today, onBack, onClose }: { car: PaperCar; kind: PaperKind; today: string; onBack: () => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [from, setFrom] = useState('');
  const [ends, setEnds] = useState('');
  const { busy, error, run } = useSave(onBack);
  const expires = kind !== 'vehicle_yellow_card';
  const newest = car.cells[kind].docs[0]?.ends;
  const missing = !file ? 'Add the photo or PDF.' : !from ? 'Type the date on the paper.' : from > today ? 'The date on the paper is in the future.' : expires && !ends ? 'Type the last day.' : expires && ends < from ? 'The last day is before the first day.' : '';
  return (
    <Modal open onClose={onClose} title={`${PAPER[kind]}, ${car.plate}`} subtitle="The old papers stay, so nothing is lost" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void run(async () => supabase.rpc('add_paper', { p: { kind, vehicle: car.id, file_path: await uploadPaper(kind, car.id, file!), file_name: file!.name, document_date: from, expires_on: expires ? ends : null } })); }}>
        <FilePick file={file} onChange={setFile} />
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Date on the paper">{() => <DateInput value={from} max={today} onChange={setFrom} />}</Field>
          {expires && <Field label="Last day it is good" hint={newest && ends && ends <= newest ? `The one we have is good until ${longDay(newest)}. This one will be kept as an old paper.` : undefined}>{() => <DateInput value={ends} onChange={setEnds} />}</Field>}
        </div>
        <Save busy={busy} error={error} missing={missing}>Save the paper</Save>
        <button type="button" className="link min-h-[44px]" onClick={onBack}>Back to the car</button>
      </form>
    </Modal>
  );
}

export function DocState({ d }: { d: DriverDoc }) {
  if (d.state === 'waiting') return <Label tone="attention">{d.mine ? 'Waiting to be confirmed' : 'To confirm'}</Label>;
  if (d.state === 'returned') return <Label tone="danger">Sent back: {d.note}</Label>;
  if (d.state === 'confirmed') return <Label tone="success">Confirmed{d.checked_by ? ` by ${d.checked_by}` : ''}</Label>;
  return <Label>On file from before</Label>;
}

/** One driver: the contract and the termination letter, with their dates, and who confirmed them. */
export function DriverPapers({ driver, today, canCheck, canAny, onClose }: { driver: PaperDriver; today: string; canCheck: boolean; canAny: boolean; onClose: () => void }) {
  const [adding, setAdding] = useState<DriverPaperKind | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const { busy, error, run } = useSave(() => { setBack(null); setNote(''); });
  const kinds: DriverPaperKind[] = driver.left ? ['driver_contract', 'driver_termination_letter'] : ['driver_contract'];
  const check = (doc: string, ok: boolean) => void run(() => supabase.rpc('check_paper', { p_doc: doc, p_ok: ok, p_note: ok ? null : note.trim() }));
  if (adding) return <AddDriverPaper driver={driver} kind={adding} today={today} onBack={() => setAdding(null)} onClose={onClose} />;
  return (
    <Modal open onClose={onClose} title={driver.name} subtitle={driver.left ? `Left${driver.ended ? ` on ${longDay(driver.ended)}` : ''}` : `${driver.car ?? 'No car'}${driver.start ? `, since ${longDay(driver.start)}` : ''}`} maxWidth="max-w-lg">
      <div className="space-y-7 text-[16px]">
        {kinds.map((k) => {
          const docs = driver.docs.filter((d) => d.kind === k);
          return (
            <section key={k}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <h3 className="flex-1 min-w-[180px] font-semibold">{DRIVER_PAPER[k]}{driver.needs === k && !driver.have && <span className="block text-[15px] font-normal text-danger">Missing</span>}</h3>
                <button type="button" className={simpleButton} onClick={() => setAdding(k)}>{docs.length ? 'Add another' : 'Add'}</button>
              </div>
              <ul className="mt-2 divide-y divide-line border-y border-line empty:hidden">{docs.map((d) => (
                <li key={d.id} className="py-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <p>{k === 'driver_contract' ? 'Signed' : 'Given'} {longDay(d.date)}{d.effective && <span className="block text-[15px] text-fg-muted">{k === 'driver_contract' ? 'Starts' : 'Last day of work'} {longDay(d.effective)}</span>}<span className="block text-[14px] text-fg-muted">Added {longDay(d.at)}{d.by ? ` by ${d.by}` : ''}</span></p>
                    <button type="button" className="link min-h-[44px]" onClick={() => void openPaper(d.path)}>Open the paper</button>
                  </div>
                  <DocState d={d} />
                  {d.state === 'waiting' && canCheck && (!d.mine || canAny) && (back === d.id ? (
                    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (note.trim().length > 2) check(d.id, false); }}>
                      <Field label="What is wrong?">{(id) => <input id={id} className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: the stamp is missing" />}</Field>
                      <Save busy={busy} error={error} missing={note.trim().length < 3 ? 'Write what is wrong.' : ''}>Send it back</Save>
                    </form>
                  ) : (
                    <div><p className="text-[14px] text-fg-muted">Open the paper first. Are the name, the dates and the signatures right?</p>
                      <div className="mt-2 flex flex-wrap gap-3"><button type="button" disabled={busy} className="btn-primary min-h-[44px] px-5" onClick={() => check(d.id, true)}>Yes, confirm it</button><button type="button" disabled={busy} className={simpleButton} onClick={() => setBack(d.id)}>Send it back</button></div>
                      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}</div>
                  ))}
                </li>))}</ul>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}

function AddDriverPaper({ driver, kind, today, onBack, onClose }: { driver: PaperDriver; kind: DriverPaperKind; today: string; onBack: () => void; onClose: () => void }) {
  const contract = kind === 'driver_contract';
  const [file, setFile] = useState<File | null>(null);
  const [date, setDate] = useState('');
  const [eff, setEff] = useState(contract ? driver.start ?? '' : driver.ended ?? '');
  const [how, setHow] = useState<string>('');
  const [sealed, setSealed] = useState(false);
  const { busy, error, run } = useSave(onBack);
  const missing = !file ? 'Add the photo or PDF.' : !date ? 'Type the date written on the paper.' : date > today ? 'The date on the paper is in the future.' : !eff ? (contract ? 'Type the day it starts.' : 'Type the last day of work.')
    : contract && !sealed ? 'The contract must be signed by both sides and stamped.' : !contract && !how ? 'Say how the driver got the letter.' : '';
  return (
    <Modal open onClose={onClose} title={`${DRIVER_PAPER[kind]}, ${driver.name}`} subtitle="After you save, the other person confirms it" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void run(async () => supabase.rpc('add_paper', { p: { kind, driver: driver.id, file_path: await uploadPaper(kind, driver.id, file!), file_name: file!.name, document_date: date, effective_on: eff, sealed, delivered_how: contract ? null : how } })); }}>
        <FilePick file={file} onChange={setFile} />
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label={contract ? 'Date it was signed' : 'Date on the letter'}>{() => <DateInput value={date} max={today} onChange={setDate} />}</Field>
          <Field label={contract ? 'Day the work starts' : 'Last day of work'} hint={contract && driver.start && eff && eff !== driver.start ? `Kivu Daily says ${longDay(driver.start)}. Check which one is right.` : undefined}>{() => <DateInput value={eff} onChange={setEff} />}</Field>
        </div>
        {contract
          ? <label className="flex items-center gap-3 min-h-[44px] cursor-pointer"><input type="checkbox" className="h-5 w-5" checked={sealed} onChange={(e) => setSealed(e.target.checked)} /> Signed by both sides, and stamped by Kivu Ride</label>
          : <Choice label="How did the driver get it?" items={DELIVERED_HOW.map((d) => [d.key as string, d.label])} value={how} onChange={setHow} />}
        <Save busy={busy} error={error} missing={missing}>Save the paper</Save>
        <button type="button" className="link min-h-[44px]" onClick={onBack}>Back to the driver</button>
      </form>
    </Modal>
  );
}
