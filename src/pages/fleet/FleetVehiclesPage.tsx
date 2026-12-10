import { useState, useMemo } from 'react';
import { Pager, usePaged } from '../../ui/Pager';
import { Search, Plus, Car, ShieldCheck, ShieldAlert, Smartphone, FileCheck2, FileSignature, Receipt, Wallet, UserRound, UserPlus, Wrench, Moon, Search as SearchIcon, MoreHorizontal, Check } from 'lucide-react';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useFleetData, canEditFleet, driverShiftShort, canSeeDriverPayments, fineAmountPaid, formatDateLabelSafe } from '../../lib/fleet';
import { supabase } from '../../lib/supabase';
import { useOwedNow } from '../../lib/recovery';
import { todayStr } from '../../lib/utils';
import { DriverAvatar } from '../../components/fleet/driverUi';
import { Driver, Vehicle } from '../../lib/supabase';
import ViewToggle, { ViewMode } from '../../components/ViewToggle';
import { Num, Table } from '../../ui/Table';
import EntryActions from '../../components/EntryActions';
import VehicleDrawer from '../../components/fleet/VehicleDrawer';
import { EntityLink } from '../../os/EntityLink';
import { usePeek } from '../../os/peek';
import ExportButton from '../../components/fleet/ExportButton';
import { missingInspection, useLegalDocs } from '../../lib/legalDocs';
import { Label, StatCard } from '../../ui/kit';

interface VehicleDrawerState { vehicle: Vehicle | null; startEditing: boolean }

interface FleetVehiclesPageProps { data?: ReturnType<typeof useFleetData> }

export default function FleetVehiclesPage({ data }: FleetVehiclesPageProps = {}) {
  return data ? <FleetVehiclesPageView data={data} /> : <FleetVehiclesPageWithData />;
}

function FleetVehiclesPageWithData() {
  return <FleetVehiclesPageView data={useFleetData()} />;
}

function FleetVehiclesPageView({ data }: { data: ReturnType<typeof useFleetData> }) {
  const { profile } = useAuth();
  const peek = usePeek();
  const { drivers, vehicles, fines, finePayments, loading, reload } = data;
  const canEdit = canEditFleet(profile);
  const [view, setView] = useState<ViewMode>('table');
  const [search, setSearch] = useState('');
  const [vehicleDrawer, setVehicleDrawer] = useState<VehicleDrawerState | null>(null);
  // Put a driver on a car / say why it has none.
  const [assigning, setAssigning] = useState<Vehicle | null>(null);
  const [explaining, setExplaining] = useState<Vehicle | null>(null);
  // Kivu Ride's inspection document, uploaded when a car is added.
  const legal = useLegalDocs();
  const seesDocs = profile?.role === 'managing_director' || ['fleet', 'it', 'finance'].includes(profile?.department?.slug ?? '');
  const noInspection = (v: Vehicle) => seesDocs && !legal.loading && missingInspection(v, legal.docs);

  const driversForVehicle = (vehicleId: string) => drivers.filter((d) => d.vehicle_id === vehicleId && d.contract_status !== 'ended');

  // Money (never shown to the Call Center): what each driver owes up to yesterday.
  const showMoney = canSeeDriverPayments(profile);
  const owedNow = useOwedNow(showMoney);
  // Since when each driver has been on their car.
  const since = useCarSince();
  const sinceOf = (d: Driver, vehicleId: string) => since.get(`${d.id}:${vehicleId}`) ?? d.start_date ?? null;
  // Every fine on the car, whoever was driving; what is still unpaid.
  const finesOf = useMemo(() => {
    const out = new Map<string, { n: number; total: number; unpaid: number }>();
    for (const f of fines) {
      if (!f.vehicle_id) continue;
      const x = out.get(f.vehicle_id) ?? { n: 0, total: 0, unpaid: 0 };
      x.n++; x.total += Number(f.amount); x.unpaid += Math.max(Number(f.amount) - fineAmountPaid(f.id, finePayments), 0);
      out.set(f.vehicle_id, x);
    }
    return out;
  }, [fines, finePayments]);
  const yesterday = formatDateLabelSafe(new Date(Date.parse(`${todayStr()}T12:00:00Z`) - 864e5).toISOString().slice(0, 10));

  const filteredVehicles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...vehicles].sort((a, b) => a.plate_number.localeCompare(b.plate_number));
    if (!q) return sorted;
    return sorted.filter((v) =>
      v.plate_number.toLowerCase().includes(q) ||
      driversForVehicle(v.id).some((d) => d.full_name.toLowerCase().includes(q))
    );
  }, [vehicles, drivers, search]);

  // Cars with a driver first; cars without one in a group of their own.
  const hasDriver = (v: Vehicle) => driversForVehicle(v.id).length > 0;
  const carsWithDriver = useMemo(() => filteredVehicles.filter(hasDriver), [filteredVehicles, drivers]);
  const carsNoDriver = useMemo(() => filteredVehicles.filter((v) => !hasDriver(v)), [filteredVehicles, drivers]);
  const pgWithDriver = usePaged(carsWithDriver, { key: 'cars-cards' });
  const pgNoDriver = usePaged(carsNoDriver, { key: 'cars-cards' });
  // Numbered 1, 2, 3… by plate (cars with a driver first), the same number whatever the search.
  const numberOf = useMemo(() => new Map([...vehicles]
    .sort((a, b) => Number(!hasDriver(a)) - Number(!hasDriver(b)) || a.plate_number.localeCompare(b.plate_number))
    .map((v, i) => [v.id, i + 1])), [vehicles, drivers]);
  const totals = useMemo(() => {
    let withDriver = 0, owed = 0, owing = 0, fineUnpaid = 0, fineTotal = 0;
    for (const v of vehicles) {
      const ds = driversForVehicle(v.id);
      if (ds.length) withDriver++;
      for (const d of ds) { const o = owedNow.owed.get(d.id)?.owes ?? 0; if (o > 0) { owed += o; owing++; } }
      const f = finesOf.get(v.id); if (f) { fineUnpaid += f.unpaid; fineTotal += f.total; }
    }
    return { withDriver, owed, owing, fineUnpaid, fineTotal };
  }, [vehicles, drivers, owedNow.owed, finesOf]);
  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-28 skeleton rounded-xl" />)}</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2.5">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><Car size={16} className="text-blue-600 dark:text-blue-300" /> Vehicles</h2>
          <p className="text-caption text-fg-subtle mt-0.5">Plate, RURA license, device, and documents handed over with each car.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewToggle value={view} onChange={setView} />
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search plate or driver" className="input pl-8 w-full sm:w-52" />
          </div>
          <ExportButton initial="cars" />
          {canEdit && (
            <button onClick={() => setVehicleDrawer({ vehicle: null, startEditing: true })} className="btn-primary flex items-center gap-1.5 whitespace-nowrap">
              <Plus size={14} /> Add Vehicle
            </button>
          )}
        </div>
      </div>

      <div className={`grid grid-cols-2 ${showMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3`}>
        <StatCard label="Cars" icon={Car} value={vehicles.length} sub={`${vehicles.length - totals.withDriver} without a driver`} />
        <StatCard label="With a driver now" icon={UserRound} value={totals.withDriver} sub={`of ${vehicles.length} cars`} />
        {showMoney && <StatCard label="Drivers owe" icon={Wallet} value={totals.owed.toLocaleString('en-US')} tone={totals.owed > 0 ? 'danger' : 'success'} sub={totals.owing ? `${totals.owing} driver${totals.owing === 1 ? '' : 's'} · days up to ${yesterday}` : `Nothing owed up to ${yesterday}`} />}
        <StatCard label="Fines not paid" icon={Receipt} value={totals.fineUnpaid.toLocaleString('en-US')} tone={totals.fineUnpaid > 0 ? 'attention' : undefined} sub={`of ${totals.fineTotal.toLocaleString('en-US')} in fines on the cars`} />
      </div>

      {view === 'cards' && filteredVehicles.length === 0 && (
        <div className="card p-10 text-center">
          <Car size={26} className="text-fg-subtle mx-auto mb-2" />
          <p className="text-small text-fg-subtle">{search ? 'No car matches.' : 'No vehicles yet.'}</p>
        </div>
      )}
      {view === 'cards' && [
        { key: 'with', title: 'With a driver', pg: pgWithDriver },
        { key: 'none', title: 'No driver', pg: pgNoDriver },
      ].filter((g) => g.pg.pager.total > 0).map((g) => (
        <section key={g.key} className="space-y-2">
          <GroupHeading title={g.title} n={g.pg.pager.total} />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {g.pg.rows.map((v) => {
            const assigned = driversForVehicle(v.id);
            return (
              <div
                key={v.id}
                onClick={() => setVehicleDrawer({ vehicle: v, startEditing: false })}
                className="card p-4 text-left cursor-pointer hover:shadow-md hover:border-brand/30 transition-all"
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <p className="text-small font-semibold">{v.plate_number}</p>
                  <EntryActions
                    onView={() => setVehicleDrawer({ vehicle: v, startEditing: false })}
                    onEdit={() => setVehicleDrawer({ vehicle: v, startEditing: true })}
                    canEdit={canEdit}
                  />
                </div>
                {(v.make || v.model || v.color) && (
                  <p className="text-caption text-fg-muted mb-2">
                    {[v.make, v.model, v.color].filter(Boolean).join(' · ')}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  <span className={`inline-flex items-center gap-1 text-micro font-medium px-1.5 py-0.5 rounded-full ${
                    v.rura_license_status === 'provided'
                      ? 'text-positive bg-positive/10'
                      : 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-500/10'
                  }`}>
                    {v.rura_license_status === 'provided' ? <ShieldCheck size={9} /> : <ShieldAlert size={9} />}
                    RURA {v.rura_license_status === 'provided' ? 'provided' : 'pending'}
                  </span>
                  {noInspection(v) && <Label tone="danger" icon={FileSignature}>Inspection missing</Label>}
                  {v.device_label && (
                    <span className="inline-flex items-center gap-1 text-micro font-medium text-brand-700 dark:text-brand-300 bg-brand/10 px-1.5 py-0.5 rounded-full">
                      <Smartphone size={9} /> {v.device_label}
                    </span>
                  )}
                  {v.documents.map((doc, i) => (
                    <span key={i} className="inline-flex items-center gap-1 text-micro font-medium text-fg-muted bg-inset px-1.5 py-0.5 rounded-full">
                      <FileCheck2 size={9} /> {doc}
                    </span>
                  ))}
                </div>
                <div className="pt-2 border-t border-line-muted ">
                  {assigned.length === 0 ? (
                    <IdleChip v={v} />
                  ) : (
                    <p className="text-micro text-fg-muted ">
                      {assigned.map((d) => `${d.full_name} (${driverShiftShort(d)})`).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          <Pager pager={g.pg.pager} noun="cars" className="col-span-full" />
        </div>
        </section>
      ))}

      {view === 'table' && [
        { key: 'with', title: 'With a driver', rows: carsWithDriver },
        { key: 'none', title: 'No driver', rows: carsNoDriver },
      ].filter((g) => g.rows.length > 0 || (g.key === 'with' && filteredVehicles.length === 0)).map((g) => (
        <section key={g.key} className="space-y-2">
          {filteredVehicles.length > 0 && <GroupHeading title={g.title} n={g.rows.length} />}
        <Table
          rows={g.rows}
          rowKey={(v) => v.id}
          paged={false}
          noun="cars"
          empty={{ icon: Car, title: search ? 'No car matches.' : 'No vehicles yet.' }}
          rowClassName={(v) => (driversForVehicle(v.id).length ? '' : 'bg-inset/40')}
          onRowClick={(v) => peek.open({ type: 'car', id: v.id, label: v.plate_number })}
          columns={[
            {
              key: 'car', header: <span className="pl-8">Car</span>, className: '!w-[1%] !max-w-none whitespace-nowrap',
              cell: (v) => (
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-6 h-6 shrink-0 rounded-md bg-inset border border-line-muted flex items-center justify-center text-micro font-semibold tabular-nums text-fg-muted">{numberOf.get(v.id)}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span onClick={(e) => e.stopPropagation()} className="whitespace-nowrap"><EntityLink type="car" id={v.id} label={v.plate_number} className="font-mono font-semibold tracking-wide" /></span>
                      {noInspection(v) && <Label tone="danger" icon={FileSignature} title="Inspection missing">Inspection</Label>}
                    </div>
                    <p className="text-caption text-fg-muted truncate">{[v.make, v.model, v.color].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                </div>
              ),
            },
            {
              key: 'driver', header: 'Driver now · since', className: 'min-w-[14rem]',
              cell: (v) => {
                const ds = driversForVehicle(v.id);
                if (!ds.length) return (
                  <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <IdleChip v={v} onClick={canEdit ? () => setExplaining(v) : undefined} />
                    {canEdit && <button className="btn-ghost h-7 px-2 text-caption" onClick={() => setAssigning(v)}><UserPlus size={13} /> Put a driver on</button>}
                  </div>
                );
                return (
                  <div className="space-y-1.5">
                    {ds.map((d) => {
                      const from = sinceOf(d, v.id);
                      return (
                        <div key={d.id} className="flex items-center gap-2 min-w-0">
                          <DriverAvatar name={d.full_name} size={26} />
                          <div className="min-w-0">
                            <p className="truncate font-medium" onClick={(e) => e.stopPropagation()}><EntityLink type="driver" id={d.id} label={d.full_name} /></p>
                            <p className="text-caption text-fg-muted truncate">{from ? `since ${formatDateLabelSafe(from)}` : 'since —'}{driverShiftShort(d) ? ` · ${driverShiftShort(d)}` : ''}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              },
            },
            ...(showMoney ? [{
              key: 'owes', header: 'Driver owes', align: 'right' as const,
              cell: (v: Vehicle) => {
                const ds = driversForVehicle(v.id);
                if (!ds.length) return <span className="text-fg-subtle">—</span>;
                return (
                  <div className="space-y-1.5">
                    {ds.map((d) => {
                      const o = owedNow.owed.get(d.id);
                      if (!o) return <p key={d.id} className="h-[26px] flex items-center justify-end text-caption text-fg-subtle" title="Recovery has no week for this driver yet">Not on the sheet</p>;
                      const days = o.rate > 0 ? o.owes / o.rate : 0;
                      return (
                        <div key={d.id} className="min-h-[26px]">
                          <Num value={o.owes > 0 ? o.owes.toLocaleString('en-US') : o.owes < 0 ? `+${(-o.owes).toLocaleString('en-US')}` : '0'}
                            tone={o.owes > 0 ? 'danger' : 'success'}
                            sub={o.owes > 0 ? `${days >= 1 ? `${Math.round(days * 10) / 10} day${days >= 1.05 ? 's' : ''}` : 'part of a day'}` : o.owes < 0 ? 'ahead' : 'paid up'} />
                        </div>
                      );
                    })}
                  </div>
                );
              },
            }] : []),
            {
              key: 'fines', header: 'Fines on the car', align: 'right' as const,
              cell: (v) => {
                const f = finesOf.get(v.id);
                if (!f) return <span className="text-caption text-fg-subtle">None</span>;
                return <Num value={f.total.toLocaleString('en-US')} tone={f.unpaid > 0 ? 'attention' : 'muted'}
                  sub={<>{f.n} fine{f.n === 1 ? '' : 's'} · {f.unpaid > 0 ? <span className="text-attention font-medium">{f.unpaid.toLocaleString('en-US')} unpaid</span> : 'all paid'}</>} />;
              },
            },
            { key: 'device', header: 'Device', hide: 'lg', cell: (v) => v.device_label ? <span className="inline-flex items-center gap-1 text-caption text-fg-muted"><Smartphone size={12} />{v.device_label}</span> : <span className="text-fg-subtle">—</span> },
            {
              key: 'rura', header: 'RURA', hide: 'md',
              cell: (v) => v.rura_license_status === 'provided' ? <Label tone="success" icon={ShieldCheck}>Provided</Label> : <Label tone="attention" icon={ShieldAlert}>Pending</Label>,
            },
          ]}
          actions={(v) => (
            <EntryActions
              onView={() => setVehicleDrawer({ vehicle: v, startEditing: false })}
              onEdit={() => setVehicleDrawer({ vehicle: v, startEditing: true })}
              canEdit={canEdit}
            />
          )}
        />
        </section>
      ))}
      {showMoney && view === 'table' && <p className="text-caption text-fg-subtle">Driver owes: the balance carried in plus every day up to yesterday ({yesterday}), less what they paid. Today can still be paid until it ends.</p>}

      {assigning && <AssignDriverModal car={assigning} drivers={drivers} vehicles={vehicles} onClose={() => setAssigning(null)} onDone={() => { setAssigning(null); reload(); since.refresh(); }} />}
      {explaining && <IdleReasonModal car={explaining} onClose={() => setExplaining(null)} onDone={() => { setExplaining(null); reload(); }} />}
      {vehicleDrawer && (
        <VehicleDrawer
          vehicle={vehicleDrawer.vehicle}
          startEditing={vehicleDrawer.startEditing}
          canEdit={canEdit}
          onClose={() => setVehicleDrawer(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

/** When each driver started on each car: the open row of driver_car_assignments. */
function useCarSince() {
  const q = useQuery({
    queryKey: ['car-since'],
    queryFn: async () => {
      const { data, error } = await supabase.from('driver_car_assignments').select('driver_id, vehicle_id, from_date, to_date').is('to_date', null);
      if (error) throw error;
      return (data ?? []) as { driver_id: string; vehicle_id: string | null; from_date: string }[];
    },
  });
  const map = useMemo(() => new Map((q.data ?? []).filter((r) => r.vehicle_id).map((r) => [`${r.driver_id}:${r.vehicle_id}`, r.from_date])), [q.data]);
  return Object.assign(map, { refresh: () => { q.refetch(); } });
}

// ------------------------------------------------------------ cars without a driver

type IdleReason = NonNullable<Vehicle['idle_reason']>;
const IDLE: Record<IdleReason, { label: string; icon: typeof Car; tone: 'danger' | 'attention' | 'neutral' | 'done' }> = {
  fines: { label: 'Too many fines', icon: Receipt, tone: 'danger' },
  garage: { label: 'In the garage', icon: Wrench, tone: 'attention' },
  rest_day: { label: 'Rest day', icon: Moon, tone: 'done' },
  looking: { label: 'Looking for a driver', icon: SearchIcon, tone: 'neutral' },
  other: { label: 'Other', icon: MoreHorizontal, tone: 'neutral' },
};

/** Heading above a group of cars: "With a driver · 12". */
function GroupHeading({ title, n }: { title: string; n: number }) {
  return <h3 className="text-small font-semibold text-fg-muted">{title} <span className="text-fg-subtle font-normal">· {n}</span></h3>;
}

/** "No driver" and, when known, why. */
function IdleChip({ v, onClick }: { v: Vehicle; onClick?: () => void }) {
  const r = v.idle_reason ? IDLE[v.idle_reason] : null;
  const body = r ? (
    <span className="inline-flex flex-col items-start text-left">
      <Label tone={r.tone} icon={r.icon}>{v.idle_reason === 'other' && v.idle_note ? v.idle_note : r.label}</Label>
      <span className="text-micro text-fg-subtle mt-0.5">{v.idle_since ? `since ${formatDateLabelSafe(v.idle_since)}` : ''}{v.idle_note && v.idle_reason !== 'other' ? `${v.idle_since ? ' · ' : ''}${v.idle_note}` : ''}</span>
    </span>
  ) : <span className="inline-flex items-center gap-1 text-caption text-fg-subtle">No driver{onClick && <span className="text-accent-fg underline-offset-2 hover:underline"> · why?</span>}</span>;
  return onClick ? <button onClick={onClick} className="rounded-md hover:bg-hover px-1 -mx-1 py-0.5" title="Say why this car has no driver">{body}</button> : body;
}

function IdleReasonModal({ car, onClose, onDone }: { car: Vehicle; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<IdleReason | null>(car.idle_reason ?? null);
  const [note, setNote] = useState(car.idle_note ?? '');
  const [from, setFrom] = useState(car.idle_since ?? todayStr());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (r: IdleReason | null) => {
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('set_car_idle_reason', { p_vehicle: car.id, p_reason: r, p_note: note.trim() || null, p_since: r ? from : null });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onDone();
  };
  return (
    <Modal open onClose={onClose} title={`Why has ${car.plate_number} no driver?`} subtitle="Shown on the Cars page until a driver is put on it." maxWidth="max-w-md">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-1.5">
          {(Object.keys(IDLE) as IdleReason[]).map((k) => {
            const r = IDLE[k]; const Icon = r.icon;
            return (
              <button key={k} type="button" onClick={() => setReason(k)}
                className={`flex items-center gap-2.5 h-10 px-3 rounded-lg border text-body text-left ${reason === k ? 'border-accent bg-accent-muted/50 font-medium' : 'border-line hover:bg-hover'}`}>
                <Icon size={15} className="text-fg-muted" /><span className="flex-1">{r.label}</span>{reason === k && <Check size={15} className="text-accent-fg" />}
              </button>
            );
          })}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block"><span className="text-caption text-fg-muted">Since</span><DateInput value={from} onChange={setFrom} max={todayStr()} /></label>
          <label className="block"><span className="text-caption text-fg-muted">{reason === 'other' ? 'Why' : 'Note (optional)'}{reason === 'other' && <span className="text-danger"> *</span>}</span>
            <input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder={reason === 'garage' ? 'e.g. brakes, at Kicukiro garage' : reason === 'fines' ? 'e.g. 270,000 unpaid' : ''} /></label>
        </div>
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex items-center gap-2">
          {car.idle_reason && <button className="btn-ghost text-danger mr-auto" disabled={saving} onClick={() => save(null)}>Clear the reason</button>}
          <div className="flex gap-2 ml-auto">
            <button className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={!reason || saving || (reason === 'other' && !note.trim())} onClick={() => save(reason)}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function AssignDriverModal({ car, drivers, vehicles, onClose, onDone }: { car: Vehicle; drivers: Driver[]; vehicles: Vehicle[]; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [from, setFrom] = useState(todayStr());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const plate = (id: string | null) => vehicles.find((x) => x.id === id)?.plate_number ?? null;
  // Drivers with a contract running: without a car first, then those on another car.
  const pool = useMemo(() => drivers
    .filter((d) => d.contract_status !== 'ended' && d.vehicle_id !== car.id)
    .filter((d) => !q.trim() || d.full_name.toLowerCase().includes(q.trim().toLowerCase()) || (d.phone ?? '').includes(q.trim()))
    .sort((a, b) => Number(!!a.vehicle_id) - Number(!!b.vehicle_id) || a.full_name.localeCompare(b.full_name)), [drivers, q, car.id]);
  const chosen = drivers.find((d) => d.id === pick) ?? null;
  const save = async () => {
    if (!pick) return;
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('put_driver_on_car', { p_driver: pick, p_vehicle: car.id, p_from: from });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onDone();
  };
  return (
    <Modal open onClose={onClose} title={`Put a driver on ${car.plate_number}`} subtitle="A driver already in Kivu Daily, with a contract running." maxWidth="max-w-lg">
      <div className="space-y-3">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a driver" className="input pl-8" />
        </div>
        <div className="max-h-72 overflow-y-auto rounded-lg border border-line divide-y divide-line-muted">
          {pool.length === 0 && <p className="p-4 text-center text-caption text-fg-subtle">No driver with a contract running matches.</p>}
          {pool.map((d) => (
            <button key={d.id} type="button" onClick={() => setPick(d.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left ${pick === d.id ? 'bg-accent-muted/50' : 'hover:bg-hover'}`}>
              <DriverAvatar name={d.full_name} size={28} />
              <span className="flex-1 min-w-0">
                <span className="block truncate font-medium">{d.full_name}</span>
                <span className="block text-caption text-fg-muted truncate">{d.vehicle_id ? `Now on ${plate(d.vehicle_id) ?? 'another car'}` : 'No car'}{d.phone ? ` · ${d.phone}` : ''}</span>
              </span>
              {pick === d.id && <Check size={16} className="text-accent-fg" />}
            </button>
          ))}
        </div>
        <label className="block max-w-[14rem]"><span className="text-caption text-fg-muted">On the car since</span><DateInput value={from} onChange={setFrom} max={todayStr()} /></label>
        {chosen?.vehicle_id && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption">{chosen.full_name} leaves <b>{plate(chosen.vehicle_id)}</b>, which will then have no driver.</p>}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!pick || saving || !from} onClick={save}><UserPlus size={14} /> {saving ? 'Saving…' : chosen ? `Put ${chosen.full_name.split(' ')[0]} on ${car.plate_number}` : 'Put on the car'}</button>
        </div>
      </div>
    </Modal>
  );
}
