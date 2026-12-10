import { useState, useMemo } from 'react';
import { Pager, usePaged } from '../../ui/Pager';
import { Search, Plus, Car, ShieldCheck, ShieldAlert, Smartphone, FileCheck2, FileSignature, Receipt, Wallet, UserRound } from 'lucide-react';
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

  const pgFilteredVehicles = usePaged(filteredVehicles, { key: 'cars-cards' });
  // Numbered 1, 2, 3… by plate, the same number whatever the search.
  const numberOf = useMemo(() => new Map([...vehicles].sort((a, b) => a.plate_number.localeCompare(b.plate_number)).map((v, i) => [v.id, i + 1])), [vehicles]);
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

      {view === 'cards' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {pgFilteredVehicles.rows.map((v) => {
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
                    <p className="text-micro text-fg-subtle">Unassigned</p>
                  ) : (
                    <p className="text-micro text-fg-muted ">
                      {assigned.map((d) => `${d.full_name} (${driverShiftShort(d)})`).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          <Pager pager={pgFilteredVehicles.pager} noun="cars" className="col-span-full" />
          {filteredVehicles.length === 0 && (
            <div className="card p-10 text-center col-span-full">
              <Car size={26} className="text-fg-subtle mx-auto mb-2" />
              <p className="text-small text-fg-subtle">No vehicles yet.</p>
            </div>
          )}
        </div>
      )}

      {view === 'table' && (
        <Table
          rows={filteredVehicles}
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
                if (!ds.length) return <span className="text-caption text-fg-subtle">No driver</span>;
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
      )}
      {showMoney && view === 'table' && <p className="text-caption text-fg-subtle">Driver owes: the balance carried in plus every day up to yesterday ({yesterday}), less what they paid. Today can still be paid until it ends.</p>}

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
  return useMemo(() => new Map((q.data ?? []).filter((r) => r.vehicle_id).map((r) => [`${r.driver_id}:${r.vehicle_id}`, r.from_date])), [q.data]);
}
