import { useState, useMemo } from 'react';
import { Pager, usePaged } from '../../ui/Pager';
import { Search, Plus, Car, ShieldCheck, ShieldAlert, Smartphone, FileCheck2, FileSignature, Receipt, Wallet, UserRound, UserPlus, Wrench, Moon, Search as SearchIcon, MoreHorizontal, Check, Settings2, BatteryWarning, AlertTriangle, StopCircle, Building2, UserMinus, ExternalLink, RotateCcw } from 'lucide-react';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useFleetData, canEditFleet, driverShiftShort, canSeeDriverPayments, fineAmountPaid, formatDateLabelSafe } from '../../lib/fleet';
import { supabase } from '../../lib/supabase';
import { useOwedNow, type DayCell } from '../../lib/recovery';
import { CompaniesModal, useCompanyCars, termText, type CompanyCar } from '../../components/fleet/CompanyWork';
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
import { Popover, MenuItem, MenuDivider, MenuLabel } from '../../ui/Popover';
import RenewContractDrawer from '../../components/fleet/RenewContractDrawer';
import { useNavigate } from 'react-router-dom';
import { useAccess } from '../../os/access';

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
  const qc = useQueryClient();
  const { drivers, vehicles, fines, finePayments, deposits, contractEvents, loading, reload } = data;
  const nav = useNavigate();
  const canEdit = canEditFleet(profile);
  // Taking a driver off a car: Fleet, IT and the Recovery team (Finance, or anyone with Recovery access).
  const a = useAccess();
  const canRemove = canEdit || a.in('fleet', 'finance', 'it') || a.grants.has('recovery');
  const [view, setView] = useState<ViewMode>('table');
  const [search, setSearch] = useState('');
  const [vehicleDrawer, setVehicleDrawer] = useState<VehicleDrawerState | null>(null);
  // Put a driver on a car / say why it has none.
  const [assigning, setAssigning] = useState<Vehicle | null>(null);
  const [explaining, setExplaining] = useState<Vehicle | null>(null);
  // Take a driver off a car; start a new contract for a past driver, on a car.
  const [removing, setRemoving] = useState<{ driver: Driver; car: Vehicle } | null>(null);
  const [renewing, setRenewing] = useState<{ driver: Driver; carId: string } | null>(null);
  // The ⋯ menu next to a driver on a car.
  const driverMenu = (d: Driver, v: Vehicle) => canRemove && (
    <span onClick={(e) => e.stopPropagation()} className="shrink-0">
      <Popover placement="bottom-end" width={240} trigger={<button className="btn-ghost h-7 w-7 p-0 justify-center" aria-label={`More for ${d.full_name}`}><MoreHorizontal size={15} /></button>}>
        {(close) => <div className="py-1">
          <MenuLabel>{d.full_name.split(' ')[0]} on {v.plate_number}</MenuLabel>
          <MenuItem icon={ExternalLink} label="Open the driver" onClick={() => { close(); nav(`/fleet/drivers/${d.id}`); }} />
          <MenuDivider />
          <MenuItem icon={UserMinus} danger label="Remove from this car" onClick={() => { close(); setRemoving({ driver: d, car: v }); }} />
        </div>}
      </Popover>
    </span>
  );
  const [only, setOnly] = useState<CarState | 'stopped' | null>(null);
  // The companies window: on its own, from a car ("Working for a company"), or open at one company.
  const [companies, setCompanies] = useState<{ forCar?: Vehicle | null; open?: string | null } | null>(null);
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
  // Cars working for a company: the company, its driver and this week's trips.
  const company = useCompanyCars();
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

  // The state of each car: on the road, or what Fleet said is going on.
  const hasDriver = (v: Vehicle) => driversForVehicle(v.id).length > 0;
  const stateOf = (v: Vehicle): CarState => v.company_client_id ? 'company' : v.idle_reason ?? (hasDriver(v) ? 'road' : 'unknown');
  const rank = (v: Vehicle) => STATE_ORDER.indexOf(stateOf(v));
  const counts = useMemo(() => {
    const c = new Map<CarState, number>();
    for (const v of vehicles) c.set(stateOf(v), (c.get(stateOf(v)) ?? 0) + 1);
    return c;
  }, [vehicles, drivers]);
  const isStopped = (v: Vehicle) => hasDriver(v) && stateOf(v) !== 'road' && stateOf(v) !== 'company';
  const shown = useMemo(() => filteredVehicles.filter((v) => !only || (only === 'stopped' ? isStopped(v) : stateOf(v) === only)), [filteredVehicles, only, drivers]);
  // Three groups: working this week; with a driver but off the road; no driver. Longest off the road first.
  const byState = (a: Vehicle, b: Vehicle) => rank(a) - rank(b) || (a.idle_since ?? '9').localeCompare(b.idle_since ?? '9') || a.plate_number.localeCompare(b.plate_number);
  const groups = useMemo(() => [
    { key: 'road', title: 'On the road', sub: 'working this week', rows: shown.filter((v) => stateOf(v) === 'road') },
    { key: 'company', title: 'Working for a company', sub: 'driver paid monthly, the company pays the trips', rows: shown.filter((v) => stateOf(v) === 'company') },
    { key: 'stopped', title: 'With a driver, off the road', sub: 'follow up', rows: shown.filter(isStopped).sort(byState) },
    { key: 'none', title: 'No driver', sub: undefined, rows: shown.filter((v) => !hasDriver(v) && stateOf(v) !== 'company').sort(byState) },
  ].filter((g) => g.rows.length > 0), [shown, drivers]);
  const pgRoad = usePaged(groups.find((g) => g.key === 'road')?.rows ?? [], { key: 'cars-cards' });
  const pgStopped = usePaged(groups.find((g) => g.key === 'stopped')?.rows ?? [], { key: 'cars-cards' });
  const pgNone = usePaged(groups.find((g) => g.key === 'none')?.rows ?? [], { key: 'cars-cards' });
  const pgCompany = usePaged(groups.find((g) => g.key === 'company')?.rows ?? [], { key: 'cars-cards' });
  const pagers: Record<string, ReturnType<typeof usePaged<Vehicle>>> = { road: pgRoad, company: pgCompany, stopped: pgStopped, none: pgNone };
  // Numbered 1, 2, 3… in the order shown (working first), the same number whatever the search.
  const numberOf = useMemo(() => new Map([...vehicles]
    .sort((a, b) => Number(!hasDriver(a) && !a.company_client_id) - Number(!hasDriver(b) && !b.company_client_id) || Number(isStopped(a)) - Number(isStopped(b)) || byState(a, b))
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
          <button onClick={() => setCompanies({})} className="btn-secondary flex items-center gap-1.5 whitespace-nowrap"><Building2 size={14} /> Companies</button>
          <ExportButton initial="cars" />
          {canEdit && (
            <button onClick={() => setVehicleDrawer({ vehicle: null, startEditing: true })} className="btn-primary flex items-center gap-1.5 whitespace-nowrap">
              <Plus size={14} /> Add Vehicle
            </button>
          )}
        </div>
      </div>

      <div className={`grid grid-cols-2 ${showMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3`}>
        <StatCard label="On the road" icon={Car} value={(counts.get('road') ?? 0) + (counts.get('company') ?? 0)} tone="success" sub={`of ${vehicles.length} cars${counts.get('company') ? ` · ${counts.get('company')} for companies` : ''}`} />
        <StatCard label="Off the road" icon={StopCircle} value={vehicles.length - (counts.get('road') ?? 0) - (counts.get('company') ?? 0)} tone={vehicles.length - (counts.get('road') ?? 0) - (counts.get('company') ?? 0) > 0 ? 'attention' : undefined}
          sub={`${vehicles.filter(isStopped).length} with a driver · ${vehicles.length - totals.withDriver} without`} />
        {showMoney && <StatCard label="Drivers owe" icon={Wallet} value={totals.owed.toLocaleString('en-US')} tone={totals.owed > 0 ? 'danger' : 'success'} sub={totals.owing ? `${totals.owing} driver${totals.owing === 1 ? '' : 's'} · days up to ${yesterday}` : `Nothing owed up to ${yesterday}`} />}
        <StatCard label="Fines not paid" icon={Receipt} value={totals.fineUnpaid.toLocaleString('en-US')} tone={totals.fineUnpaid > 0 ? 'attention' : undefined} sub={`of ${totals.fineTotal.toLocaleString('en-US')} in fines on the cars`} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show cars by state">
        <button onClick={() => setOnly(null)} className={`h-8 px-3 rounded-full border text-caption ${only === null ? 'border-accent bg-accent-muted/50 font-semibold' : 'border-line hover:bg-hover'}`}>All · {vehicles.length}</button>
        {vehicles.some(isStopped) && <button onClick={() => setOnly(only === 'stopped' ? null : 'stopped')} className={`h-8 px-3 rounded-full border text-caption ${only === 'stopped' ? 'border-accent bg-accent-muted/50 font-semibold' : 'border-line hover:bg-hover'}`}>Driver but off the road · {vehicles.filter(isStopped).length}</button>}
        {STATE_ORDER.filter((k) => counts.get(k)).map((k) => {
          const r = STATES[k]; const Icon = r.icon;
          return (
            <button key={k} onClick={() => setOnly(only === k ? null : k)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-caption ${only === k ? 'border-accent bg-accent-muted/50 font-semibold' : 'border-line hover:bg-hover'}`}>
              <Icon size={13} className="text-fg-muted" />{r.short} · {counts.get(k)}
            </button>
          );
        })}
      </div>

      {view === 'cards' && shown.length === 0 && (
        <div className="card p-10 text-center">
          <Car size={26} className="text-fg-subtle mx-auto mb-2" />
          <p className="text-small text-fg-subtle">{search || only ? 'No car matches.' : 'No vehicles yet.'}</p>
        </div>
      )}
      {view === 'cards' && groups.map((gr) => ({ ...gr, pg: pagers[gr.key] })).map((g) => (
        <section key={g.key} className="space-y-2">
          <GroupHeading title={g.title} n={g.rows.length} sub={g.sub} />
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
                <div className="pt-2 border-t border-line-muted space-y-1.5">
                  <StateChip v={v} state={stateOf(v)} company={company.get(v.id)} onClick={canEdit ? () => setExplaining(v) : undefined} />
                  {company.get(v.id) && <p className="text-micro text-fg-muted">{company.get(v.id)!.driver ?? 'No driver named'} · paid monthly · {Number(company.get(v.id)!.fares).toLocaleString('en-US')} in {company.get(v.id)!.trips} trips this week</p>}
                  {assigned.map((d) => (
                    <div key={d.id} className="flex items-center gap-1 text-micro text-fg-muted">
                      <span className="flex-1 truncate">{d.full_name} ({driverShiftShort(d)})</span>
                      {driverMenu(d, v)}
                    </div>
                  ))}
                  {!assigned.length && !company.get(v.id) && canEdit && (
                    <button className="btn-ghost h-7 px-2 text-caption" onClick={(e) => { e.stopPropagation(); setAssigning(v); }}><UserPlus size={13} /> Put a driver on</button>
                  )}
                  {showMoney && assigned.map((d) => { const o = owedNow.owed.get(d.id); return o ? <WeekDots key={d.id} days={o.days} /> : null; })}
                </div>
              </div>
            );
          })}
          <Pager pager={g.pg.pager} noun="cars" className="col-span-full" />
        </div>
        </section>
      ))}

      {view === 'table' && (groups.length ? groups : [{ key: 'road', title: '', sub: undefined, rows: [] as Vehicle[] }]).map((g) => (
        <section key={g.key} className="space-y-2">
          {shown.length > 0 && <GroupHeading title={g.title} n={g.rows.length} sub={g.sub} />}
        <Table
          rows={g.rows}
          rowKey={(v) => v.id}
          paged={false}
          noun="cars"
          empty={{ icon: Car, title: search || only ? 'No car matches.' : 'No vehicles yet.' }}
          rowClassName={(v) => (stateOf(v) === 'road' || stateOf(v) === 'company' ? '' : 'bg-inset/40')}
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
              key: 'state', header: 'State', className: 'min-w-[10rem]',
              cell: (v) => <StateChip v={v} state={stateOf(v)} company={company.get(v.id)} onClick={canEdit ? () => setExplaining(v) : undefined} />,
            },
            {
              key: 'driver', header: 'Driver now · since', className: 'min-w-[13rem]',
              cell: (v) => {
                const ds = driversForVehicle(v.id);
                const co = company.get(v.id);
                if (co && !ds.length) return (
                  <div className="flex items-center gap-2 min-w-0">
                    <DriverAvatar name={co.driver ?? '?'} size={26} />
                    <div className="min-w-0">
                      <p className="truncate font-medium" onClick={(e) => e.stopPropagation()}>{co.driver_id ? <EntityLink type="driver" id={co.driver_id} label={co.driver ?? 'Driver'} /> : <span className="text-fg-subtle">No driver named</span>}</p>
                      <p className="text-caption text-fg-muted truncate">Paid monthly · {co.client}{co.since ? ` since ${formatDateLabelSafe(co.since)}` : ''}</p>
                    </div>
                  </div>
                );
                if (!ds.length) return (
                  <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <span className="text-caption text-fg-subtle">No driver</span>
                    {canEdit && <button className="btn-ghost h-7 px-2 text-caption" onClick={() => setAssigning(v)}><UserPlus size={13} /> Put a driver on</button>}
                  </div>
                );
                const free = ds.length === 1 && (ds[0].shift === 'day' || ds[0].shift === 'night') ? (ds[0].shift === 'day' ? 'night' : 'day') : null;
                return (
                  <div className="space-y-1.5">
                    {free && canEdit && <button className="btn-ghost h-7 px-2 text-caption" onClick={(e) => { e.stopPropagation(); setAssigning(v); }}><UserPlus size={13} /> Put a {free} driver on</button>}
                    {ds.map((d) => {
                      const from = sinceOf(d, v.id);
                      return (
                        <div key={d.id} className="flex items-center gap-2 min-w-0">
                          <DriverAvatar name={d.full_name} size={26} />
                          <div className="min-w-0">
                            <p className="truncate font-medium" onClick={(e) => e.stopPropagation()}><EntityLink type="driver" id={d.id} label={d.full_name} /></p>
                            <p className="text-caption text-fg-muted truncate">{from ? `since ${formatDateLabelSafe(from)}` : 'since —'}{driverShiftShort(d) ? ` · ${driverShiftShort(d)}` : ''}</p>
                          </div>
                          <span className="ml-auto">{driverMenu(d, v)}</span>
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
                if (!ds.length && company.get(v.id)) return <span className="text-caption text-fg-muted">Company pays</span>;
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
            }, {
              key: 'week', header: 'This week', hide: 'md' as const,
              cell: (v: Vehicle) => {
                const ds = driversForVehicle(v.id);
                const co = company.get(v.id);
                if (co && !ds.length) return (
                  <div title={`Finished trips on this car from Sunday, from the ride platform. ${co.tagged} already put on ${co.client}.`}>
                    <p className="font-semibold tabular-nums">{Number(co.fares).toLocaleString('en-US')} <span className="text-caption font-normal text-fg-muted">in trips</span></p>
                    <p className="text-micro text-fg-subtle tabular-nums">{co.trips} trip{co.trips === 1 ? '' : 's'} · {co.tagged} on {co.client}</p>
                  </div>
                );
                if (!ds.length) return <span className="text-fg-subtle">—</span>;
                return (
                  <div className="space-y-1.5">
                    {ds.map((d) => {
                      const o = owedNow.owed.get(d.id);
                      if (!o) return <p key={d.id} className="h-[26px] flex items-center text-caption text-fg-subtle">—</p>;
                      return (
                        <div key={d.id} className="min-h-[26px]">
                          <WeekDots days={o.days} />
                          <p className="text-micro text-fg-subtle mt-0.5 tabular-nums">{o.paid.toLocaleString('en-US')} paid · {Math.min(o.daysPaid, o.daysDue)} of {o.daysDue} day{o.daysDue === 1 ? '' : 's'}</p>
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
      {showMoney && view === 'table' && <p className="text-caption text-fg-subtle">Driver owes: the balance carried in plus every day up to yesterday ({yesterday}), less what they paid. Today can still be paid until it ends. This week: one square a day from Sunday, green paid, amber part paid, red not paid, grey not charged.</p>}

      {assigning && <AssignDriverModal car={assigning} drivers={drivers} vehicles={vehicles} onClose={() => setAssigning(null)} onDone={() => { setAssigning(null); reload(); since.refresh(); qc.invalidateQueries({ queryKey: ['car-driver-history'] }); }}
        onRenew={(d) => { setRenewing({ driver: d, carId: assigning.id }); setAssigning(null); }} />}
      {removing && <RemoveDriverModal driver={removing.driver} car={removing.car} since={sinceOf(removing.driver, removing.car.id)} showMoney={showMoney}
        onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); reload(); since.refresh(); qc.invalidateQueries({ queryKey: ['car-driver-history'] }); }} />}
      {renewing && <RenewContractDrawer driver={renewing.driver} drivers={drivers} vehicles={vehicles} deposits={deposits} contractEvents={contractEvents} initialVehicleId={renewing.carId}
        onClose={() => setRenewing(null)} onSaved={() => { setRenewing(null); reload(); since.refresh(); }} />}
      {explaining && <CarStateModal car={explaining} hasDriver={hasDriver(explaining)} company={company.get(explaining.id)}
        onCompany={(open) => { setCompanies({ forCar: explaining, open }); setExplaining(null); }}
        onClose={() => setExplaining(null)} onDone={() => { setExplaining(null); reload(); qc.invalidateQueries({ queryKey: ['company-cars'] }); }} />}
      {companies && <CompaniesModal vehicles={vehicles} drivers={drivers} canEdit={canEdit} forCar={companies.forCar} openCompany={companies.open}
        onClose={() => setCompanies(null)} onSaved={() => { setCompanies(null); reload(); }} />}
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

// ------------------------------------------------------------ the state of each car

type IdleReason = NonNullable<Vehicle['idle_reason']>;
/** What a car can be, for Fleet's follow-up. 'road': a driver and nothing wrong; 'unknown': no driver and no reason given. */
export type CarState = IdleReason | 'road' | 'company' | 'unknown';
const STATES: Record<CarState, { label: string; short: string; icon: typeof Car; tone: 'danger' | 'attention' | 'neutral' | 'done' | 'success'; hint?: string }> = {
  road: { label: 'On the road', short: 'On the road', icon: Check, tone: 'success' },
  company: { label: 'Working for a company', short: 'Company', icon: Building2, tone: 'success' },
  garage: { label: 'In the garage', short: 'Garage', icon: Wrench, tone: 'danger', hint: 'e.g. brakes, at Kicukiro garage' },
  maintenance: { label: 'Maintenance or service', short: 'Maintenance', icon: Settings2, tone: 'attention', hint: 'e.g. 20,000 km service' },
  battery: { label: 'Battery or charging problem', short: 'Battery', icon: BatteryWarning, tone: 'danger', hint: 'e.g. not charging above 60%' },
  accident: { label: 'Accident', short: 'Accident', icon: AlertTriangle, tone: 'danger', hint: 'e.g. waiting for the insurance' },
  fines: { label: 'Stopped for fines', short: 'Fines', icon: Receipt, tone: 'danger', hint: 'e.g. 270,000 unpaid' },
  rest_day: { label: 'Rest day', short: 'Rest day', icon: Moon, tone: 'done' },
  looking: { label: 'Waiting for a driver', short: 'Waiting for a driver', icon: SearchIcon, tone: 'neutral' },
  other: { label: 'Other', short: 'Other', icon: MoreHorizontal, tone: 'neutral' },
  unknown: { label: 'No driver, no reason given', short: 'No reason given', icon: UserRound, tone: 'attention' },
};
/** The order cars and filters are shown in: working first, then what needs following up. */
const STATE_ORDER: CarState[] = ['road', 'company', 'garage', 'battery', 'accident', 'maintenance', 'fines', 'rest_day', 'looking', 'other', 'unknown'];
/** States Fleet can pick (the others follow from the driver). */
const PICKABLE: IdleReason[] = ['garage', 'maintenance', 'battery', 'accident', 'fines', 'rest_day', 'looking', 'other'];

const daysSince = (d: string | null | undefined) => d ? Math.max(0, Math.round((Date.parse(`${todayStr()}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5)) : null;

/** Heading above a group of cars: "On the road · 12". */
function GroupHeading({ title, n, sub }: { title: string; n: number; sub?: string }) {
  return <h3 className="text-small font-semibold text-fg-muted">{title} <span className="text-fg-subtle font-normal">· {n}{sub ? ` · ${sub}` : ''}</span></h3>;
}

/** The car's state, since when, and the note; click to change it. */
function StateChip({ v, state, company, onClick }: { v: Vehicle; state: CarState; company?: CompanyCar; onClick?: () => void }) {
  const r = STATES[state];
  const n = state === 'road' || state === 'unknown' ? null : daysSince(state === 'company' ? v.company_since : v.idle_since);
  const body = (
    <span className="inline-flex flex-col items-start text-left min-w-0">
      <Label tone={r.tone} icon={r.icon}>{state === 'other' && v.idle_note ? v.idle_note : state === 'company' && company ? company.client : r.short}</Label>
      {state === 'company' && (company?.until && company.until < todayStr()
        ? <span className="text-micro text-danger mt-0.5">Ended {formatDateLabelSafe(company.until)}: say what it does now</span>
        : <span className="text-micro text-fg-subtle mt-0.5">{company?.term === 'temporary' && company.until ? `Until ${formatDateLabelSafe(company.until)}` : 'Ongoing'}{v.company_since ? ` · ${n ? `${n} day${n === 1 ? '' : 's'}` : 'since today'}` : ''}</span>)}
      {state !== 'road' && state !== 'unknown' && state !== 'company' && (v.idle_since || v.idle_note) && (
        <span className="text-micro text-fg-subtle mt-0.5 max-w-[13rem] truncate" title={v.idle_note ?? undefined}>
          {v.idle_since ? `since ${formatDateLabelSafe(v.idle_since)}${n ? ` · ${n} day${n === 1 ? '' : 's'}` : ' · today'}` : ''}{v.idle_note && state !== 'other' ? `${v.idle_since ? ' · ' : ''}${v.idle_note}` : ''}
        </span>
      )}
      {state === 'unknown' && onClick && <span className="text-micro text-accent-fg mt-0.5">Say why</span>}
    </span>
  );
  return onClick ? <button onClick={(e) => { e.stopPropagation(); onClick(); }} className="rounded-md hover:bg-hover px-1 -mx-1 py-0.5" title="Change the car's state">{body}</button> : body;
}

/** The driver's week, Sunday to Saturday: one square a day. */
function WeekDots({ days }: { days: DayCell[] }) {
  const tone: Record<DayCell['state'], string> = {
    paid: 'bg-positive', part: 'bg-attention', unpaid: 'bg-danger', future: 'bg-inset border border-line', excused: 'bg-fg-subtle/40', none: 'bg-transparent border border-dashed border-line-muted',
  };
  const word: Record<DayCell['state'], string> = { paid: 'paid', part: 'part paid', unpaid: 'not paid', future: 'still to come', excused: 'not charged', none: 'not on the car' };
  return (
    <span className="inline-flex gap-0.5" aria-label="This week, day by day">
      {days.map((c) => <span key={c.day} title={`${formatDateLabelSafe(c.day)}: ${word[c.state]}${c.note?.reason ? ` (${c.note.reason})` : ''}`} className={`w-2.5 h-2.5 rounded-[3px] ${tone[c.state]}`} />)}
    </span>
  );
}

function CarStateModal({ car, hasDriver, company, onCompany, onClose, onDone }: { car: Vehicle; hasDriver: boolean; company?: CompanyCar; onCompany: (open: string | null) => void; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<IdleReason | null>(car.idle_reason ?? null);
  const [note, setNote] = useState(car.idle_note ?? '');
  const [from, setFrom] = useState(car.idle_since ?? todayStr());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const log = useQuery({
    queryKey: ['car-state-log', car.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('car_state_log').select('state, note, since, set_at, set_by_profile:profiles!car_state_log_set_by_fkey(full_name)').eq('vehicle_id', car.id).order('set_at', { ascending: false }).limit(8);
      if (error) throw error;
      return (data ?? []) as unknown as { state: IdleReason | null; note: string | null; since: string | null; set_at: string; set_by_profile: { full_name: string } | null }[];
    },
  });
  const save = async (r: IdleReason | null) => {
    setSaving(true); setErr(null);
    // A car that worked for a company and now has another state stops working for it.
    if (car.company_client_id) {
      const c = await supabase.rpc('end_car_company', { p_vehicle: car.id });
      if (c.error) { setSaving(false); setErr(c.error.message); return; }
    }
    const { error } = await supabase.rpc('set_car_idle_reason', { p_vehicle: car.id, p_reason: r, p_note: r ? note.trim() || null : null, p_since: r ? from : null });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onDone();
  };
  const choices = PICKABLE.filter((k) => hasDriver ? k !== 'looking' : true);
  return (
    <Modal open onClose={onClose} title={`${car.plate_number}: what is going on?`} maxWidth="max-w-md"
      subtitle={hasDriver ? 'The car has a driver. Say if it is off the road, and since when.' : 'The car has no driver. Say why, and since when.'}>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-1.5">
          {hasDriver && (
            <button type="button" onClick={() => setReason(null)}
              className={`flex items-center gap-2.5 h-10 px-3 rounded-lg border text-body text-left ${reason === null ? 'border-accent bg-accent-muted/50 font-medium' : 'border-line hover:bg-hover'}`}>
              <Check size={15} className="text-positive" /><span className="flex-1">On the road, all good</span>{reason === null && <Check size={15} className="text-accent-fg" />}
            </button>
          )}
          {company ? (
            <div className="rounded-lg border-2 border-accent bg-accent-muted/40 px-3 py-2.5">
              <p className="flex items-center gap-2 font-medium"><Building2 size={15} className="text-accent-fg" /> Works for {company.client}</p>
              <p className="text-caption text-fg-muted mt-0.5">{company.driver ?? 'No driver named'} · {termText(company.term, company.from, company.until)}</p>
              <div className="flex gap-2 mt-2">
                <button type="button" className="btn-secondary h-8 text-caption" onClick={() => onCompany(company.client_id)}>Open {company.client}</button>
                <button type="button" className="btn-ghost h-8 text-caption text-danger" disabled={saving} onClick={async () => {
                  setSaving(true); setErr(null);
                  const { error } = await supabase.rpc('end_car_company', { p_vehicle: car.id });
                  setSaving(false);
                  if (error) setErr(error.message); else onDone();
                }}>Take it off {company.client}'s work</button>
              </div>
              <p className="text-micro text-fg-subtle mt-1.5">Choosing another state below also takes it off.</p>
            </div>
          ) : (
            <button type="button" onClick={() => onCompany(null)}
              className="flex items-center gap-2.5 h-10 px-3 rounded-lg border text-body text-left border-line hover:bg-hover">
              <Building2 size={15} className="text-fg-muted" /><span className="flex-1">Working for a company (e.g. CEVR)</span><span className="text-caption text-fg-subtle">choose →</span>
            </button>
          )}
          {choices.map((k) => {
            const r = STATES[k]; const Icon = r.icon;
            return (
              <button key={k} type="button" onClick={() => setReason(k)}
                className={`flex items-center gap-2.5 h-10 px-3 rounded-lg border text-body text-left ${reason === k ? 'border-accent bg-accent-muted/50 font-medium' : 'border-line hover:bg-hover'}`}>
                <Icon size={15} className="text-fg-muted" /><span className="flex-1">{r.label}</span>{reason === k && <Check size={15} className="text-accent-fg" />}
              </button>
            );
          })}
        </div>
        {reason && (
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block"><span className="text-caption text-fg-muted">Since</span><DateInput value={from} onChange={setFrom} max={todayStr()} /></label>
            <label className="block"><span className="text-caption text-fg-muted">{reason === 'other' ? 'What is going on' : 'Note (optional)'}{reason === 'other' && <span className="text-danger"> *</span>}</span>
              <input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder={STATES[reason].hint ?? ''} /></label>
          </div>
        )}
        {(log.data?.length ?? 0) > 0 && (
          <div>
            <p className="text-caption font-semibold text-fg-muted mb-1">Before</p>
            <ul className="space-y-1 text-caption">
              {log.data!.map((x, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-fg-subtle tabular-nums shrink-0 w-24">{x.since ? formatDateLabelSafe(x.since) : formatDateLabelSafe(x.set_at.slice(0, 10))}</span>
                  <span className="min-w-0"><b className="font-medium">{x.state ? STATES[x.state].label : 'Back on the road'}</b>{x.note ? ` · ${x.note}` : ''}{x.set_by_profile ? <span className="text-fg-subtle"> · {x.set_by_profile.full_name}</span> : null}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex items-center gap-2">
          {!hasDriver && car.idle_reason && <button className="btn-ghost text-danger mr-auto" disabled={saving} onClick={() => save(null)}>Clear the reason</button>}
          <div className="flex gap-2 ml-auto">
            <button className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={saving || (!reason && !hasDriver) || (reason === 'other' && !note.trim()) || (reason === (car.idle_reason ?? null) && note === (car.idle_note ?? '') && from === (car.idle_since ?? todayStr()))}
              onClick={() => save(reason)}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function AssignDriverModal({ car, drivers, vehicles, onClose, onDone, onRenew }: { car: Vehicle; drivers: Driver[]; vehicles: Vehicle[]; onClose: () => void; onDone: () => void; onRenew: (d: Driver) => void }) {
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [from, setFrom] = useState(todayStr());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const plate = (id: string | null) => vehicles.find((x) => x.id === id)?.plate_number ?? null;
  // Every driver in Kivu Daily: without a car first, then those on another
  // car (they move here), then past drivers (a new contract starts).
  const group = (d: Driver) => (d.contract_status === 'ended' ? 2 : d.vehicle_id ? 1 : 0);
  const pool = useMemo(() => drivers
    .filter((d) => !(d.vehicle_id === car.id && d.contract_status !== 'ended'))
    .filter((d) => !q.trim() || d.full_name.toLowerCase().includes(q.trim().toLowerCase()) || (d.phone ?? '').includes(q.trim()))
    .sort((a, b) => group(a) - group(b) || a.full_name.localeCompare(b.full_name)), [drivers, q, car.id]);
  const chosen = drivers.find((d) => d.id === pick) ?? null;
  const past = chosen?.contract_status === 'ended';
  // A one-shift driver takes the day or the night seat; whole-car models take the car.
  const onCar = drivers.filter((d) => d.vehicle_id === car.id && d.contract_status !== 'ended');
  const taken = (sh: 'day' | 'night') => onCar.find((d) => d.id !== chosen?.id && (d.shift === sh || d.shift === 'full' || !d.shift)) ?? null;
  const oneShift = !!chosen && !past && chosen.model === 'one_shift';
  const [seat, setSeat] = useState<'day' | 'night' | null>(null);
  const own = chosen && (chosen.shift === 'day' || chosen.shift === 'night') ? chosen.shift : null;
  const seatNow = oneShift ? (seat ?? (own && !taken(own) ? own : !taken('day') ? 'day' : !taken('night') ? 'night' : null)) : null;
  const save = async () => {
    if (!chosen) return;
    if (past) { onRenew(chosen); return; }
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('put_driver_on_car', { p_driver: chosen.id, p_vehicle: car.id, p_from: from, p_shift: seatNow });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onDone();
  };
  const heads = ['Without a car', 'On another car: they move here', 'Past drivers: a new contract starts'];
  return (
    <Modal open onClose={onClose} title={`Put a driver on ${car.plate_number}`} subtitle="Anyone in Kivu Daily. Someone on another car moves here; a past driver starts a new contract." maxWidth="max-w-lg">
      <div className="space-y-3">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a driver by name or phone" className="input pl-8" />
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-line">
          {pool.length === 0 && <p className="p-4 text-center text-caption text-fg-subtle">No driver matches.</p>}
          {pool.map((d, i) => (
            <div key={d.id}>
              {(i === 0 || group(pool[i - 1]) !== group(d)) && <p className="sticky top-0 z-10 bg-surface-2 border-b border-line-muted px-3 py-1 text-micro font-semibold uppercase tracking-wide text-fg-subtle">{heads[group(d)]}</p>}
              <button type="button" onClick={() => { setPick(d.id); setSeat(null); }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left border-b border-line-muted ${pick === d.id ? 'bg-accent-muted/50' : 'hover:bg-hover'}`}>
                <DriverAvatar name={d.full_name} size={28} />
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-medium">{d.full_name}</span>
                  <span className="block text-caption text-fg-muted truncate">{d.contract_status === 'ended' ? 'Contract ended' : d.vehicle_id ? `Now on ${plate(d.vehicle_id) ?? 'another car'}` : 'No car'}{d.phone ? ` · ${d.phone}` : ''}</span>
                </span>
                {pick === d.id && <Check size={16} className="text-accent-fg" />}
              </button>
            </div>
          ))}
        </div>
        {oneShift && (
          <div>
            <p className="text-caption text-fg-muted mb-1">{chosen!.full_name.split(' ')[0]} works one shift: which one?</p>
            <div className="flex gap-1.5">
              {(['day', 'night'] as const).map((sh) => {
                const t = taken(sh);
                return (
                  <button key={sh} type="button" disabled={!!t} onClick={() => setSeat(sh)} title={t ? `Taken by ${t.full_name}` : undefined}
                    className={`rounded-lg border px-3 h-9 text-body ${seatNow === sh ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'} disabled:opacity-40 disabled:cursor-not-allowed`}>
                    {sh === 'day' ? 'Day shift' : 'Night shift'}{t ? ` · ${t.full_name.split(' ')[0]}` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {chosen && !past && !oneShift && onCar.length > 0 && <p className="rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-caption">{chosen.full_name.split(' ')[0]} drives the whole car, and {onCar.map((d) => d.full_name).join(' and ')} {onCar.length === 1 ? 'is' : 'are'} already on it. Remove them first, or pick a one-shift driver.</p>}
        {chosen && !past && <label className="block max-w-[14rem]"><span className="text-caption text-fg-muted">On the car since</span><DateInput value={from} onChange={setFrom} max={todayStr()} /></label>}
        {chosen && !past && chosen.vehicle_id && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption">{chosen.full_name} leaves <b>{plate(chosen.vehicle_id)}</b>, which will then be waiting for a driver. Both cars' histories keep the move.</p>}
        {past && <p className="rounded-lg border border-line bg-inset px-3 py-2 text-caption">{chosen!.full_name}'s contract ended. Next, start a new contract: the start date, their first payment and the shift, with <b>{car.plate_number}</b> already chosen.</p>}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!chosen || saving || (!past && !from) || (oneShift && !seatNow) || (!!chosen && !past && !oneShift && onCar.length > 0)} onClick={save}>
            {past ? <><RotateCcw size={14} /> Start a new contract</> : <><UserPlus size={14} /> {saving ? 'Saving…' : chosen ? `Put ${chosen.full_name.split(' ')[0]} on ${car.plate_number}` : 'Put on the car'}</>}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const REMOVE_REASONS: { key: string; label: string }[] = [
  { key: 'payments', label: 'Not paying' },
  { key: 'conduct', label: 'Conduct or safety' },
  { key: 'garage', label: 'The car is going to the garage' },
  { key: 'rest', label: 'Days off or resting' },
  { key: 'driver_left', label: 'The driver left or stopped' },
  { key: 'other', label: 'Other' },
];

/** Take a driver off a car: the last day they had it and why. History keeps it; the car waits for a driver. */
export function RemoveDriverModal({ driver, car, since, showMoney, onClose, onDone }: { driver: Driver; car: Vehicle; since: string | null; showMoney: boolean; onClose: () => void; onDone: () => void }) {
  const [last, setLast] = useState(todayStr());
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = driver.full_name.split(' ')[0];
  const save = async () => {
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('take_driver_off_car', { p_driver: driver.id, p_last_day: last, p_reason: reason, p_note: note.trim() || null });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    onDone();
  };
  const ok = !!reason && !!last && (reason !== 'other' || !!note.trim()) && (!since || last >= since);
  return (
    <Modal open onClose={onClose} title={`Remove ${driver.full_name} from ${car.plate_number}`} subtitle={since ? `On this car since ${formatDateLabelSafe(since)}.` : undefined} maxWidth="max-w-lg">
      <div className="space-y-3">
        <label className="block max-w-[14rem]"><span className="text-caption text-fg-muted">Last day {first} had the car <span className="text-danger">*</span></span>
          <DateInput value={last} onChange={setLast} max={todayStr()} min={since ?? undefined} /></label>
        <div>
          <p className="text-caption text-fg-muted mb-1">Why <span className="text-danger">*</span></p>
          <div className="grid sm:grid-cols-2 gap-1.5">
            {REMOVE_REASONS.map((r) => (
              <button key={r.key} type="button" onClick={() => setReason(r.key)}
                className={`rounded-lg border px-3 h-9 text-left text-body ${reason === r.key ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>{r.label}</button>
            ))}
          </div>
        </div>
        <label className="block"><span className="text-caption text-fg-muted">Details{reason === 'other' && <span className="text-danger"> *</span>}</span>
          <textarea className="input mt-1 min-h-[4rem]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened, in a line or two" /></label>
        <div className="rounded-lg border border-line bg-inset px-3 py-2 text-caption space-y-1">
          <p className="font-semibold text-fg">What happens</p>
          <p>• <b>{car.plate_number}</b> has no driver from {last ? formatDateLabelSafe(shiftDayLocal(last, 1)) : 'the next day'} and shows <b>{reason === 'garage' ? 'Garage' : 'Waiting for a driver'}</b>.</p>
          <p>• The car's history keeps {first}'s time on it, with this reason. Their own history too.</p>
          <p>• {first} stays in Kivu Daily with <b>no car</b>, and can be put on any car later.</p>
          {showMoney && <p className="text-attention">• {first}'s contract keeps running, so they <b>still owe their daily payment</b>. If they are leaving, end their contract from their page instead.</p>}
        </div>
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary !bg-danger hover:!bg-danger/90" disabled={!ok || saving} onClick={save}><UserMinus size={14} /> {saving ? 'Removing…' : `Remove ${first}`}</button>
        </div>
      </div>
    </Modal>
  );
}

const shiftDayLocal = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
