import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Car, ChevronRight, Infinity as InfinityIcon, CalendarRange, Plus, Search, Trash2, UserRound, X, AlertTriangle } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase, type Driver, type Vehicle } from '../../lib/supabase';
import { sundayOf } from '../../lib/recovery';
import { todayStr } from '../../lib/utils';
import { formatDateLabelSafe } from '../../lib/fleet';

// Cars working for a company (e.g. CEVR): the company pays for the trips and
// the driver is paid monthly, so these cars are not in Recovery's daily
// payments. One window lists the companies; one form makes or changes a
// company's work: its terms (ongoing, or temporary from - to) and its cars
// with their drivers, all picked from Kivu Daily.

export interface CompanyCar {
  vehicle_id: string; client_id: string; client: string; since: string | null;
  term: 'ongoing' | 'temporary' | null; from: string | null; until: string | null;
  driver_id: string | null; driver: string | null; driver_phone: string | null;
  trips: number; fares: number; tagged: number; tagged_fares: number;
}
export interface Company {
  id: string; name: string; contact_name: string | null; contact_phone: string | null;
  fleet_term: 'ongoing' | 'temporary' | null; fleet_from: string | null; fleet_until: string | null; cars: number;
}

const money = (n: number) => Math.round(Number(n)).toLocaleString('en-US');
const carName = (v: Vehicle) => [v.make, v.model].filter(Boolean).join(' ') || 'Car';

/** Each company car with its company, driver and this week's finished trips (Sunday to today). */
export function useCompanyCars() {
  const from = sundayOf(todayStr());
  const q = useQuery({
    queryKey: ['company-cars', from],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('company_cars', { p_from: from, p_to: todayStr() });
      if (error) throw error;
      return (data ?? []) as CompanyCar[];
    },
  });
  return useMemo(() => new Map((q.data ?? []).map((c) => [c.vehicle_id, c])), [q.data]);
}

function useCompanies() {
  return useQuery({
    queryKey: ['company-clients'],
    queryFn: async () => { const { data, error } = await supabase.rpc('company_clients'); if (error) throw error; return (data ?? []) as Company[]; },
  });
}

/** "Ongoing since 30 Nov 2026" / "Temporary · 7 Dec – 20 Dec 2026" / "Ended 20 Dec 2026". */
export function termText(term: string | null, from: string | null, until: string | null) {
  if (!term) return 'Terms not set';
  if (term === 'ongoing') return `Ongoing${from ? ` since ${formatDateLabelSafe(from)}` : ''}`;
  if (until && until < todayStr()) return `Ended ${formatDateLabelSafe(until)}`;
  return `Temporary · ${from ? formatDateLabelSafe(from) : '?'} – ${until ? formatDateLabelSafe(until) : '?'}`;
}

/**
 * The companies window. `forCar`: opened from a car ("Working for a company"),
 * so each company offers to add that car, and a new company starts with it.
 */
export function CompaniesModal({ vehicles, drivers, canEdit, forCar, openCompany, onClose, onSaved }: {
  vehicles: Vehicle[]; drivers: Driver[]; canEdit: boolean; forCar?: Vehicle | null; openCompany?: string | null;
  onClose: () => void; onSaved: () => void;
}) {
  const companies = useCompanies();
  const cars = useCompanyCars();
  const [editing, setEditing] = useState<{ company: Company | null; addCar: Vehicle | null } | null>(null);
  const opened = openCompany ? (companies.data ?? []).find((c) => c.id === openCompany) : undefined;
  if (opened && !editing) return <CompanyForm company={opened} addCar={forCar ?? null} vehicles={vehicles} drivers={drivers} companyCars={cars} canEdit={canEdit} onBack={onClose} onClose={onClose} onSaved={onSaved} />;
  if (editing) return <CompanyForm company={editing.company} addCar={editing.addCar} vehicles={vehicles} drivers={drivers} companyCars={cars} canEdit={canEdit} onBack={() => setEditing(null)} onClose={onClose} onSaved={onSaved} />;

  const byCompany = (id: string) => [...cars.values()].filter((c) => c.client_id === id);
  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title={forCar ? `Which company does ${forCar.plate_number} work for?` : 'Companies'}
      subtitle={forCar ? 'Choose the company, or make a new one. Next you choose the driver.' : 'Cars working for a company: the company pays the trips and the driver is paid monthly.'}>
      <div className="space-y-3">
        {canEdit && (
          <button onClick={() => setEditing({ company: null, addCar: forCar ?? null })}
            className="w-full flex items-center gap-3 rounded-xl border-2 border-dashed border-accent/50 px-4 py-3 text-left hover:bg-accent-muted/30">
            <span className="grid place-items-center w-9 h-9 rounded-lg bg-accent-muted text-accent-fg"><Plus size={18} /></span>
            <span className="flex-1"><span className="block font-semibold">New company</span><span className="text-caption text-fg-muted">Name, ongoing or temporary, then its cars and drivers</span></span>
            <ChevronRight size={16} className="text-fg-subtle" />
          </button>
        )}
        {companies.isLoading && <p className="text-caption text-fg-subtle">Loading…</p>}
        {(companies.data ?? []).map((c) => {
          const list = byCompany(c.id);
          const fares = list.reduce((s, x) => s + Number(x.fares), 0);
          const trips = list.reduce((s, x) => s + x.trips, 0);
          const ended = c.fleet_term === 'temporary' && c.fleet_until && c.fleet_until < todayStr();
          const already = forCar && forCar.company_client_id === c.id;
          return (
            <button key={c.id} onClick={() => setEditing({ company: c, addCar: forCar ?? null })}
              className="w-full rounded-xl border border-line px-4 py-3 text-left hover:bg-hover">
              <div className="flex items-start gap-3">
                <span className="grid place-items-center w-9 h-9 rounded-lg bg-inset text-fg-muted shrink-0"><Building2 size={18} /></span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold">{c.name} {already && <span className="text-caption font-normal text-positive">· {forCar!.plate_number} works here</span>}</p>
                  <p className={`text-caption ${ended ? 'text-danger' : 'text-fg-muted'}`}>{termText(c.fleet_term, c.fleet_from, c.fleet_until)} · {list.length} car{list.length === 1 ? '' : 's'}</p>
                  {list.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5">
                      {list.map((x) => {
                        const v = vehicles.find((y) => y.id === x.vehicle_id);
                        return <li key={x.vehicle_id} className="text-caption"><span className="font-medium">{v?.plate_number}</span> <span className="text-fg-muted">· {x.driver ?? 'no driver named'} · {x.trips} trip{x.trips === 1 ? '' : 's'} this week, {money(x.fares)} RWF</span></li>;
                      })}
                    </ul>
                  )}
                </div>
                <div className="text-right shrink-0">
                  {list.length > 0 && <><p className="font-semibold tabular-nums">{money(fares)}</p><p className="text-micro text-fg-subtle">{trips} trips this week</p></>}
                  <p className="text-caption text-accent-fg mt-1">{forCar && !already ? `Add ${forCar.plate_number} here →` : 'Open →'}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

interface Row { key: string; vehicle_id: string | null; since: string; driver_id: string | null; new_name: string; new_phone: string }
let rowKey = 0;
const newRow = (vehicle_id: string | null, since: string): Row => ({ key: `r${rowKey++}`, vehicle_id, since, driver_id: null, new_name: '', new_phone: '' });

/** Make or change a company's work: 1 the company, 2 how long, 3 its cars and drivers. */
function CompanyForm({ company, addCar, vehicles, drivers, companyCars, canEdit, onBack, onClose, onSaved }: {
  company: Company | null; addCar: Vehicle | null; vehicles: Vehicle[]; drivers: Driver[]; companyCars: Map<string, CompanyCar>;
  canEdit: boolean; onBack: () => void; onClose: () => void; onSaved: () => void;
}) {
  const qc = useQueryClient();
  const isNew = !company;
  const [name, setName] = useState(company?.name ?? '');
  const [contact, setContact] = useState(company?.contact_name ?? '');
  const [phone, setPhone] = useState(company?.contact_phone ?? '');
  const [term, setTerm] = useState<'ongoing' | 'temporary' | null>(company?.fleet_term ?? null);
  const [from, setFrom] = useState(company?.fleet_from ?? todayStr());
  const [until, setUntil] = useState(company?.fleet_until ?? '');
  const [rows, setRows] = useState<Row[]>(() => {
    const out: Row[] = [...companyCars.values()].filter((c) => company && c.client_id === company.id)
      .map((c) => ({ ...newRow(c.vehicle_id, c.since ?? ''), driver_id: c.driver_id }));
    if (addCar && !out.some((r) => r.vehicle_id === addCar.id)) out.push(newRow(addCar.id, ''));
    if (!out.length) out.push(newRow(null, ''));
    return out;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const filled = rows.filter((r) => r.vehicle_id);
  const missing = [
    isNew && name.trim().length < 2 && 'the company’s name',
    !term && 'ongoing or temporary',
    !from && 'from when',
    term === 'temporary' && !until && 'until when',
    term === 'temporary' && until && from && until < from && 'an end date after the start',
    rows.some((r) => r.vehicle_id && !r.driver_id && r.new_name.trim().length > 0 && r.new_name.trim().length < 3) && 'the new driver’s full name',
  ].filter(Boolean) as string[];
  const usedCars = new Set(rows.map((r) => r.vehicle_id).filter(Boolean));

  const save = async () => {
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('save_company_work', {
      p: {
        id: company?.id ?? null, name: name.trim(), contact_name: contact.trim(), contact_phone: phone.trim(),
        term, from, until: term === 'temporary' ? until : null,
        cars: filled.map((r) => ({ vehicle_id: r.vehicle_id, since: r.since || null, driver_id: r.driver_id, new_driver_name: r.driver_id ? null : r.new_name.trim() || null, new_driver_phone: r.driver_id ? null : r.new_phone.trim() || null })),
      },
    });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['company-cars'] });
    qc.invalidateQueries({ queryKey: ['company-clients'] });
    onSaved();
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title={isNew ? 'New company' : company!.name}
      subtitle="The company pays for the trips and its drivers are paid monthly: these cars are not in Recovery's daily payments.">
      <fieldset disabled={!canEdit || saving} className="space-y-3">
        <Step n={1} title="The company">
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="block sm:col-span-1"><span className="text-caption text-fg-muted">Name {isNew && <span className="text-danger">*</span>}</span>
              <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CEVR" disabled={!isNew} /></label>
            <label className="block"><span className="text-caption text-fg-muted">Who to call there</span>
              <input className="input mt-1" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Name" /></label>
            <label className="block"><span className="text-caption text-fg-muted">Their phone</span>
              <input className="input mt-1" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="078…" /></label>
          </div>
        </Step>

        <Step n={2} title="How long">
          <div className="grid grid-cols-2 gap-2">
            {([['ongoing', InfinityIcon, 'Ongoing', 'No end date'], ['temporary', CalendarRange, 'Temporary', 'From a day to a day']] as const).map(([k, Icon, label, sub]) => (
              <button key={k} type="button" onClick={() => setTerm(k)}
                className={`flex items-center gap-3 rounded-lg border-2 px-3 py-2.5 text-left ${term === k ? 'border-accent bg-accent-muted/40' : 'border-line hover:bg-hover'}`}>
                <Icon size={20} className={term === k ? 'text-accent-fg' : 'text-fg-muted'} />
                <span><span className="block font-semibold">{label}</span><span className="text-caption text-fg-muted">{sub}</span></span>
              </button>
            ))}
          </div>
          {term && (
            <div className="grid grid-cols-2 gap-2 mt-3 max-w-sm">
              <label className="block"><span className="text-caption text-fg-muted">From <span className="text-danger">*</span></span><DateInput value={from} onChange={setFrom} /></label>
              {term === 'temporary' && <label className="block"><span className="text-caption text-fg-muted">Until <span className="text-danger">*</span></span><DateInput value={until} onChange={setUntil} /></label>}
            </div>
          )}
        </Step>

        <Step n={3} title="Cars and drivers">
          <div className="space-y-2">
            {rows.map((r) => (
              <CarRow key={r.key} row={r} vehicles={vehicles} drivers={drivers} companyCars={companyCars} company={company} used={usedCars}
                defaultSince={isNew ? from : todayStr()} onChange={(p) => set(r.key, p)}
                onRemove={() => setRows((rs) => rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [newRow(null, '')])} />
            ))}
            {canEdit && <button type="button" className="btn-ghost h-8 text-caption" onClick={() => setRows((rs) => [...rs, newRow(null, '')])}><Plus size={14} /> Add a car</button>}
            <p className="text-micro text-fg-subtle">A car taken off this list stops working for {name.trim() || 'the company'} when you save.</p>
          </div>
        </Step>

        {err && <p className="text-caption text-danger">{err}</p>}
        {canEdit && missing.length > 0 && <p className="text-caption text-attention">Still to fill in: {missing.join(', ')}.</p>}
        <div className="flex items-center gap-2 pt-1">
          <button type="button" className="btn-ghost mr-auto" onClick={onBack}>Back</button>
          <button type="button" className="btn-secondary" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>
          {canEdit && <button type="button" className="btn-primary" disabled={saving || missing.length > 0} onClick={save}>
            {saving ? 'Saving…' : isNew ? `Make ${name.trim() || 'the company'}${filled.length ? ` with ${filled.length} car${filled.length === 1 ? '' : 's'}` : ''}` : 'Save'}
          </button>}
        </div>
      </fieldset>
    </Modal>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line p-4">
      <h3 className="flex items-center gap-2 font-semibold mb-3"><span className="grid place-items-center w-6 h-6 rounded-full bg-accent text-white text-caption">{n}</span>{title}</h3>
      {children}
    </section>
  );
}

/** One car of the company: the car, its driver (paid monthly) and since when. */
function CarRow({ row, vehicles, drivers, companyCars, company, used, defaultSince, onChange, onRemove }: {
  row: Row; vehicles: Vehicle[]; drivers: Driver[]; companyCars: Map<string, CompanyCar>; company: Company | null; used: Set<string | null>;
  defaultSince: string; onChange: (p: Partial<Row>) => void; onRemove: () => void;
}) {
  const car = vehicles.find((v) => v.id === row.vehicle_id) ?? null;
  const driver = drivers.find((d) => d.id === row.driver_id) ?? null;
  const [newDriver, setNewDriver] = useState(false);
  const elsewhere = car ? companyCars.get(car.id) : undefined;
  const daily = car ? drivers.filter((d) => d.vehicle_id === car.id && d.contract_status !== 'ended') : [];
  return (
    <div className="rounded-lg bg-inset/50 p-3 space-y-2">
      <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-start">
        <div>
          <span className="text-caption text-fg-muted flex items-center gap-1"><Car size={12} /> Car</span>
          {car ? (
            <Chosen title={car.plate_number} sub={`${carName(car)}${car.owner?.full_name ? ` · ${car.owner.full_name}` : ''}`} onClear={() => onChange({ vehicle_id: null })} />
          ) : (
            <Finder placeholder="Plate, make or owner" items={vehicles.filter((v) => !used.has(v.id))}
              match={(v, s) => `${v.plate_number} ${v.plate_number.replace(/\s/g, '')} ${carName(v)} ${v.owner?.full_name ?? ''}`.toLowerCase().includes(s)}
              render={(v) => <><span className="font-medium">{v.plate_number}</span><span className="text-caption text-fg-muted"> · {carName(v)}{v.owner?.full_name ? ` · ${v.owner.full_name}` : ''}</span></>}
              onPick={(v) => onChange({ vehicle_id: v.id })} />
          )}
        </div>
        <div>
          <span className="text-caption text-fg-muted flex items-center gap-1"><UserRound size={12} /> Driver, paid monthly</span>
          {driver ? (
            <Chosen title={driver.full_name} sub={driver.phone || 'no phone'} onClear={() => onChange({ driver_id: null })} />
          ) : newDriver ? (
            <div className="mt-1 space-y-1.5">
              <input className="input h-9" placeholder="Full name" value={row.new_name} onChange={(e) => onChange({ new_name: e.target.value })} autoFocus />
              <input className="input h-9" inputMode="tel" placeholder="Phone" value={row.new_phone} onChange={(e) => onChange({ new_phone: e.target.value })} />
              <button type="button" className="text-caption text-accent-fg" onClick={() => { setNewDriver(false); onChange({ new_name: '', new_phone: '' }); }}>Find them in Kivu Daily instead</button>
            </div>
          ) : (
            <>
              <Finder placeholder="Any driver ever in Kivu Daily" items={drivers}
                match={(d, s) => d.full_name.toLowerCase().includes(s) || (d.phone ?? '').replace(/\s/g, '').includes(s.replace(/\s/g, ''))}
                render={(d) => <><span className="font-medium">{d.full_name}</span><span className="text-caption text-fg-muted">{d.phone ? ` · ${d.phone}` : ''}{d.contract_status === 'ended' ? ' · contract ended' : ''}</span></>}
                onPick={(d) => onChange({ driver_id: d.id })} />
              <button type="button" className="text-caption text-accent-fg mt-1" onClick={() => setNewDriver(true)}>Not in Kivu Daily? Add a new driver</button>
            </>
          )}
        </div>
        <button type="button" className="btn-ghost h-8 w-8 p-0 sm:mt-5" aria-label="Take this car off" title="Take this car off" onClick={onRemove}><Trash2 size={14} /></button>
      </div>
      {car && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="block w-40"><span className="text-caption text-fg-muted">Working for them since</span><DateInput value={row.since || defaultSince} onChange={(d) => onChange({ since: d })} /></label>
          <div className="flex-1 min-w-[12rem] space-y-1">
            {elsewhere && elsewhere.client_id !== company?.id && <p className="text-caption text-attention flex gap-1"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> Works for {elsewhere.client} now: saving moves it here.</p>}
            {daily.length > 0 && <p className="text-caption text-attention flex gap-1"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {daily.map((d) => d.full_name).join(', ')} {daily.length === 1 ? 'is' : 'are'} on this car as a daily driver and stay{daily.length === 1 ? 's' : ''} in Recovery. Take them off the car in Drivers if they no longer drive it.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Chosen({ title, sub, onClear }: { title: string; sub: string; onClear: () => void }) {
  return (
    <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-1.5">
      <span className="min-w-0"><span className="block font-medium truncate">{title}</span><span className="block text-micro text-fg-muted truncate">{sub}</span></span>
      <button type="button" className="btn-ghost px-1.5 h-7" aria-label="Choose another" onClick={onClear}><X size={14} /></button>
    </div>
  );
}

/** A search box that lists matches to pick from. */
function Finder<T extends { id: string }>({ placeholder, items, match, render, onPick }: {
  placeholder: string; items: T[]; match: (x: T, s: string) => boolean; render: (x: T) => React.ReactNode; onPick: (x: T) => void;
}) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const found = s.length >= 2 ? items.filter((x) => match(x, s)).slice(0, 8) : [];
  return (
    <div className="relative mt-1">
      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
      <input className="input h-9 pl-8" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      {s.length >= 2 && (
        <ul className="absolute z-30 mt-1 w-full max-h-64 overflow-auto rounded-lg border border-line bg-surface shadow-lg divide-y divide-line-muted">
          {found.length ? found.map((x) => <li key={x.id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-hover" onClick={() => { onPick(x); setQ(''); }}>{render(x)}</button></li>)
            : <li className="px-3 py-2 text-caption text-fg-subtle">Nothing found</li>}
        </ul>
      )}
    </div>
  );
}
