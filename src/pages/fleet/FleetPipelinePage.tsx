import { useState, useMemo } from 'react';
import { Plus, Phone, Truck, FileSignature, ArrowDownWideNarrow, PauseCircle, BadgeCheck, AlertOctagon } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useFleetData, STAGES, effectiveStage, canEditFleet, canSeeDriverPayments, PAUSE_REASON_LABEL, driverShiftShort, DRIVER_MODELS, computeDepositStanding, formatDateLabelSafe, DepositStanding } from '../../lib/fleet';
import { usePaymentCalls, latestCall, carTaken, callLine, promiseState, lastPayment, PaymentCall } from '../../lib/paymentCalls';
import { driverDay, addDays } from '../../lib/performance';
import { isPausedOn } from '../../components/fleet/PauseList';
import { Driver } from '../../lib/supabase';
import ViewToggle, { ViewMode } from '../../components/ViewToggle';
import EntryActions from '../../components/EntryActions';
import DriverDrawer from '../../components/fleet/DriverDrawer';
import DriverProfilePage from './DriverProfilePage';
import { EntityLink } from '../../os/EntityLink';
import { usePeek } from '../../os/peek';
import { LEGAL_KIND, missingForDriver, useLegalDocs } from '../../lib/legalDocs';
import { FilterChips, Fields, Main, Num, SearchBox, Table } from '../../ui/Table';
import { Label } from '../../ui/kit';
import ExportButton from '../../components/fleet/ExportButton';
import { kigaliToday } from '../../lib/kigali';
import { useOwedNow } from '../../lib/recovery';
import { moneyStatus, MoneyStatus, StatusPill, DriverAvatar, PlateChip, Amount, CallChip, STATUS_STYLE } from '../../components/fleet/driverUi';

interface DriverDrawerState { driver: Driver | null; startEditing: boolean }

interface FleetPipelinePageProps { data?: ReturnType<typeof useFleetData> }

// Accepts pre-fetched data from the MD's FleetPage tab wrapper (which
// already calls useFleetData() once for its badge counts) so this page
// doesn't open a second realtime subscription under the same channel
// name - Supabase throws if two instances subscribe to it at once.
// Rendered directly by employees with no data prop, so it fetches its
// own in that case.
export default function FleetPipelinePage({ data }: FleetPipelinePageProps = {}) {
  return data ? <FleetPipelinePageView data={data} /> : <FleetPipelinePageWithData />;
}

function FleetPipelinePageWithData() {
  return <FleetPipelinePageView data={useFleetData()} />;
}

// Which drivers to show: everyone on a contract (the default), or one stage.
type Scope = 'contract' | 'all' | 'applying' | 'raw' | 'ready' | 'active' | 'flagged' | 'inactive';

interface Money { standing: DepositStanding; status: MoneyStatus; last: ReturnType<typeof lastPayment>; call: PaymentCall | null; taken: PaymentCall | null; lost30: number; promiseDue: string | null }

// Drivers (redesigned MD, 26 Nov 2026): find anyone fast, and see each
// driver's car, money, last payment and latest call on one line.
function FleetPipelinePageView({ data }: { data: ReturnType<typeof useFleetData> }) {
  const { profile } = useAuth();
  const peek = usePeek();
  const { drivers, vehicles, deposits, fines, finePayments, contractEvents, driverDocuments, loading, reload } = data;
  const canEdit = canEditFleet(profile);
  const legal = useLegalDocs();
  const missingDoc = (d: Driver) => (legal.loading ? null : missingForDriver(d, legal.docs));
  const [view, setView] = useState<ViewMode>('table');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<Scope>('contract');
  // All models, or one (One shift, Both shifts, Solo car).
  const [modelFilter, setModelFilter] = useState<string>('');
  const [driverDrawer, setDriverDrawer] = useState<DriverDrawerState | null>(null);
  // Keyed by id (not the object itself) so the profile page stays live -
  // e.g. reflects an edit made from it, or a new deposit - instead of
  // freezing on the snapshot that was current when it was opened.
  const [viewingDriverId, setViewingDriverId] = useState<string | null>(null);
  const viewingDriver = viewingDriverId ? drivers.find((d) => d.id === viewingDriverId) ?? null : null;

  // Each driver's money (never shown to the Call Center).
  const showMoney = canSeeDriverPayments(profile);
  const { calls } = usePaymentCalls();
  const today = kigaliToday();
  // What each driver on this week's sheet owes: days up to yesterday (today can still be paid).
  const owedNow = useOwedNow(showMoney);
  const owesOf = (d: Driver): number | null => (d.contract_status === 'ended' ? null : owedNow.owed.get(d.id)?.owes ?? money.get(d.id)?.standing.owes ?? null);
  const money = useMemo(() => {
    const out = new Map<string, Money>();
    if (!showMoney) return out;
    for (const d of drivers) {
      if (!d.start_date) continue;
      const ended = d.contract_status === 'ended';
      const mine = deposits.filter((x) => x.driver_id === d.id);
      const standing = computeDepositStanding(d, mine);
      const taken = ended ? null : carTaken(calls, d.id);
      const call = latestCall(calls, d.id);
      let lost30 = 0;
      if (!ended) for (let i = 1; i <= 30; i++) { const day = addDays(today, -i); if (day >= d.start_date && driverDay(d, mine, day) === 'unpaid') lost30++; }
      out.set(d.id, {
        standing, status: sheetStatus(moneyStatus(standing, { ended, taken: !!taken, today }), owedNow.owed.get(d.id)?.owes), last: lastPayment(d, mine), call, taken, lost30,
        promiseDue: call && promiseState(call, deposits) === 'pending' ? call.promised_at : null,
      });
    }
    return out;
  }, [drivers, deposits, calls, showMoney, today, owedNow.owed]);

  // Sort: by name, by who owes most, or by the earliest promise due.
  const [sortBy, setSortBy] = useState<'name' | 'owes' | 'promise'>('name');
  const inScope = (d: Driver, s: Scope) => s === 'all' || (s === 'contract' ? d.contract_status === 'active' : effectiveStage(d) === s);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = drivers.filter((d) => inScope(d, scope) && (!modelFilter || d.model === modelFilter)
      && (!q || d.full_name.toLowerCase().includes(q) || d.phone.includes(q) || (d.vehicle?.plate_number ?? '').toLowerCase().includes(q)));
    const byName = (a: Driver, b: Driver) => a.full_name.localeCompare(b.full_name);
    if (sortBy === 'owes') return [...rows].sort((a, b) => (owesOf(b) ?? -1e12) - (owesOf(a) ?? -1e12) || byName(a, b));
    if (sortBy === 'promise') return [...rows].sort((a, b) => (money.get(a.id)?.promiseDue ?? '9').localeCompare(money.get(b.id)?.promiseDue ?? '9') || byName(a, b));
    return [...rows].sort(byName);
  }, [drivers, search, scope, modelFilter, sortBy, money, owedNow.owed]);

  const byStage = useMemo(() => {
    const map: Record<string, Driver[]> = { applying: [], raw: [], ready: [], active: [], flagged: [], inactive: [] };
    for (const d of filtered) map[effectiveStage(d)].push(d);
    return map;
  }, [filtered]);


  if (loading) return <div className="space-y-3"><div className="h-16 skeleton rounded-card" />{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 skeleton rounded-card" />)}</div>;

  if (viewingDriver) {
    return (
      <>
        <DriverProfilePage driver={viewingDriver} drivers={drivers} deposits={deposits} fines={fines} finePayments={finePayments} contractEvents={contractEvents} vehicles={vehicles}
          canEdit={canEdit} onBack={() => setViewingDriverId(null)} onEdit={() => setDriverDrawer({ driver: viewingDriver, startEditing: true })} reload={reload} />
        {driverDrawer && <DriverDrawer driver={driverDrawer.driver} startEditing={driverDrawer.startEditing} vehicles={vehicles} drivers={drivers} driverDocuments={driverDocuments} canEdit={canEdit} onClose={() => setDriverDrawer(null)} onSaved={reload} />}
      </>
    );
  }

  const scopes: { key: Scope; label: string; color?: string }[] = [
    { key: 'contract', label: 'On contract' },
    ...STAGES.map((s) => ({ key: s.key as Scope, label: s.label, color: s.color })),
    { key: 'all', label: 'Everyone' },
  ];
  const countOf = (s: Scope) => drivers.filter((d) => inScope(d, s) && (!modelFilter || d.model === modelFilter)).length;
  const open = (d: Driver) => peek.open({ type: 'driver', id: d.id, label: d.full_name });
  const pausedReason = (d: Driver) => { const p = (d.pauses ?? []).find((x) => isPausedOn(x, today)); return p ? PAUSE_REASON_LABEL[p.reason] : null; };
  const stageOf = (d: Driver) => STAGES.find((st) => st.key === effectiveStage(d))!;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-lg bg-accent-muted text-accent-fg flex items-center justify-center shrink-0"><Truck size={19} /></span>
          <div>
            <h2 className="text-h2 font-semibold leading-tight">Drivers</h2>
            <p className="text-body text-fg-muted mt-0.5">Every driver from application to the road — their car, money and latest call.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton initial="drivers" />
          {canEdit && <button onClick={() => setDriverDrawer({ driver: null, startEditing: true })} className="btn-primary"><Plus size={14} /> Add driver</button>}
        </div>
      </div>

      {/* Toolbar */}
      <div className="card p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={search} onChange={setSearch} placeholder="Search name, phone or plate" className="flex-1" />
          <div className="flex gap-0.5 p-0.5 bg-inset rounded-md border border-line-muted overflow-x-auto" role="group" aria-label="Model">
            {[['', 'All models'] as const, ...Object.entries(DRIVER_MODELS).map(([k, m]) => [k, m.label] as const)].map(([k, l]) => (
              <button key={k} onClick={() => setModelFilter(k)} className={`px-2.5 h-7 rounded text-caption font-medium whitespace-nowrap ${modelFilter === k ? 'bg-surface-2 text-fg shadow-sm' : 'text-fg-muted hover:text-fg'}`}>{l}</button>
            ))}
          </div>
          {showMoney && view === 'table' && (
            <label className="relative">
              <ArrowDownWideNarrow size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle pointer-events-none" />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="input !w-auto !pl-8" aria-label="Sort">
                <option value="name">Name</option>
                <option value="owes">Owes most</option>
                <option value="promise">Promise due first</option>
              </select>
            </label>
          )}
          <ViewToggle value={view} onChange={setView} />
        </div>
        <FilterChips value={scope} onChange={setScope} items={scopes.map((s) => ({ key: s.key, label: s.label, dot: s.color, n: countOf(s.key) }))} />
      </div>

      {/* Board by stage */}
      {view === 'cards' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
          {STAGES.map((stage) => (
            <div key={stage.key} className="rounded-card bg-inset/60 border border-line-muted p-2 space-y-2">
              <div className="flex items-center gap-2 px-1 pt-0.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: stage.color }} />
                <p className="text-body font-semibold">{stage.label}</p>
                <span className="counter ml-auto">{byStage[stage.key].length}</span>
              </div>
              {byStage[stage.key].map((d) => {
                const m = money.get(d.id);
                const paused = pausedReason(d);
                const miss = missingDoc(d);
                return (
                  <div key={d.id} onClick={() => open(d)} className="card p-3 cursor-pointer hover:border-line-strong hover:shadow-md transition-all space-y-2">
                    <div className="flex items-start gap-2.5">
                      <DriverAvatar name={d.full_name} status={m?.status} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="text-body font-semibold truncate">{d.full_name}</p>
                        <p className="text-caption text-fg-subtle flex items-center gap-1"><Phone size={11} /> {d.phone}</p>
                      </div>
                      <span onClick={(e) => e.stopPropagation()}><EntryActions onView={() => open(d)} onEdit={() => setDriverDrawer({ driver: d, startEditing: true })} canEdit={canEdit} /></span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <PlateChip plate={d.vehicle?.plate_number} />
                      {d.vehicle && <span className="text-caption text-fg-subtle">{driverShiftShort(d)}</span>}
                    </div>
                    {(m || paused || miss) && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {m && <StatusPill status={m.status} size="sm" />}
                        {(owesOf(d) ?? 0) > 0 && <span className="text-caption font-semibold text-danger">{(owesOf(d) ?? 0).toLocaleString('en-US')}</span>}
                        {paused && <span className="label border-done/30 bg-done-muted text-done !h-5 !text-micro"><PauseCircle size={11} /> {paused}</span>}
                        {miss && <span className="label border-danger/30 bg-danger-muted text-danger !h-5 !text-micro"><FileSignature size={11} /> {LEGAL_KIND[miss].missing}</span>}
                      </div>
                    )}
                  </div>
                );
              })}
              {byStage[stage.key].length === 0 && <p className="text-caption text-fg-subtle text-center py-4">Nobody</p>}
            </div>
          ))}
        </div>
      )}

      {/* Table (cleaner tables, MD Dec 2026): driver, status, money, last
          paid and days lost; the phone, collateral, latest call and the
          rest open under the row. */}
      {view === 'table' && (
        <Table
          rows={filtered}
          rowKey={(d) => d.id}
          pageKey="fleet-drivers"
          resetKey={`${search}${scope}${modelFilter}${sortBy}`}
          noun="drivers"
          rowClassName={(d) => (d.contract_status === 'ended' ? 'opacity-60' : '')}
          empty={{ icon: Truck, title: drivers.length ? 'No driver matches.' : 'No drivers yet.' }}
          columns={[
            {
              key: 'driver', header: 'Driver',
              cell: (d) => {
                const miss = missingDoc(d);
                const paused = pausedReason(d);
                return (
                  <Main lead={<DriverAvatar name={d.full_name} size={32} />}
                    title={<span onClick={(e) => e.stopPropagation()}><EntityLink type="driver" id={d.id} label={d.full_name} /></span>}
                    sub={d.vehicle ? `${d.vehicle.plate_number} · ${driverShiftShort(d) || 'One shift'}` : 'No car'}
                    tags={(paused || miss) ? <>
                      {paused && <Label tone="done" icon={PauseCircle} title={paused}>Off</Label>}
                      {miss && <Label tone="danger" icon={FileSignature} title={LEGAL_KIND[miss].missing}>Papers</Label>}
                    </> : undefined} />
                );
              },
            },
            {
              key: 'status', header: 'Status',
              cell: (d) => {
                const m = money.get(d.id);
                if (m) return <StatusPill status={m.status} size="sm" />;
                const o = showMoney && d.contract_status !== 'ended' ? owedNow.owed.get(d.id) : undefined;
                if (o) return <StatusPill status={o.owes > 0 ? STATUS_LATE : { key: 'paid', label: 'Paid up', Icon: BadgeCheck, rank: 4 }} size="sm" />;
                const st = stageOf(d);
                return <span className="inline-flex items-center gap-1.5 text-caption text-fg-muted whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: st.color }} />{st.label}</span>;
              },
            },
            ...(showMoney ? [
              {
                key: 'money', header: 'Owes', align: 'right' as const,
                cell: (d: Driver) => {
                  const m = money.get(d.id);
                  const o = d.contract_status === 'ended' ? undefined : owedNow.owed.get(d.id);
                  if (o) {
                    const days = o.rate > 0 ? o.owes / o.rate : 0;
                    if (o.owes > 0) return <Num value={o.owes.toLocaleString('en-US')} tone="danger" sub={days >= 1 ? `${Math.round(days * 10) / 10} day${days >= 1.05 ? 's' : ''} · to yesterday` : 'to yesterday'} />;
                    return <Num value={o.owes < 0 ? `+${(-o.owes).toLocaleString('en-US')}` : '0'} tone="success" sub={o.owes < 0 ? 'ahead' : 'paid up'} />;
                  }
                  if (!m || d.contract_status === 'ended') return <span className="text-fg-subtle">—</span>;
                  if (m.standing.owes > 0) return <Num value={m.standing.owes.toLocaleString('en-US')} tone="danger" sub="owes" />;
                  if (m.standing.hasStarted && m.standing.nextDueDate && m.standing.nextDueAmount > 0) {
                    return <Num value={m.standing.nextDueAmount.toLocaleString('en-US')} sub={<span className={m.standing.nextDueDate <= today ? 'text-attention font-medium' : ''}>by {formatDateLabelSafe(m.standing.nextDueDate)}</span>} />;
                  }
                  return <span className="text-fg-subtle">—</span>;
                },
              },
              {
                key: 'last', header: 'Last paid', align: 'right' as const, hide: 'md' as const,
                cell: (d: Driver) => {
                  const m = money.get(d.id);
                  if (!m?.last) return <span className="text-caption text-fg-subtle">{m ? 'Never' : '—'}</span>;
                  return <Num value={formatDateLabelSafe(m.last.date)} sub={<>{m.last.amount.toLocaleString('en-US')}{m.last.pending ? <span className="text-attention"> · unconfirmed</span> : ''}</>} />;
                },
              },
              {
                key: 'lost', header: 'Lost · 30d', align: 'right' as const, hide: 'lg' as const,
                cell: (d: Driver) => { const m = money.get(d.id); return m && d.contract_status !== 'ended' ? <LostBar n={m.lost30} /> : <span className="text-fg-subtle">—</span>; },
              },
            ] : []),
          ]}
          actions={(d) => <EntryActions onView={() => open(d)} onEdit={() => setDriverDrawer({ driver: d, startEditing: true })} canEdit={canEdit} />}
          expand={(d) => <DriverRowDetails d={d} m={money.get(d.id)} stage={stageOf(d)} paused={pausedReason(d)} miss={missingDoc(d)} showMoney={showMoney} deposits={deposits} today={today} onOpen={() => open(d)} />}
        />
      )}

      {driverDrawer && <DriverDrawer driver={driverDrawer.driver} startEditing={driverDrawer.startEditing} vehicles={vehicles} drivers={drivers} driverDocuments={driverDocuments} canEdit={canEdit} onClose={() => setDriverDrawer(null)} onSaved={reload} />}
    </div>
  );
}

// On this week's sheet, owing or paid up follows what they owe up to
// yesterday; a car taken back, a day off or an ended contract still show.
function sheetStatus(st: MoneyStatus, owes: number | undefined): MoneyStatus {
  if (owes === undefined || ['taken', 'ended', 'paused', 'not_started'].includes(st.key)) return st;
  if (owes > 0) return { ...STATUS_LATE, Icon: st.key === 'late' ? st.Icon : STATUS_LATE.Icon };
  return st.key === 'paid' ? st : { key: 'paid', label: 'Paid up', Icon: BadgeCheck, rank: 4 };
}
const STATUS_LATE: MoneyStatus = { key: 'late', label: 'Owes', Icon: AlertOctagon, rank: 1 };

// Working days lost in the last 30: the number and a small bar out of 30.
function LostBar({ n }: { n: number }) {
  const tone = n === 0 ? STATUS_STYLE.paid : n <= 3 ? STATUS_STYLE.pay_today : STATUS_STYLE.late;
  return (
    <span className="inline-flex items-center gap-2 justify-end">
      <span className="w-14 h-1.5 rounded-full bg-inset overflow-hidden"><span className={`block h-full rounded-full ${tone.bar}`} style={{ width: `${Math.max(n ? 8 : 0, Math.min(100, (n / 30) * 100))}%` }} /></span>
      <span className={`text-body font-semibold tabular-nums w-5 text-right ${n ? tone.text : 'text-fg-subtle'}`}>{n}</span>
    </span>
  );
}

// What opens under a driver's row: everything the old wide row showed.
function DriverRowDetails({ d, m, stage, paused, miss, showMoney, deposits, today, onOpen }: {
  d: Driver; m: Money | undefined; stage: (typeof STAGES)[number]; paused: string | null; miss: ReturnType<typeof missingForDriver> | null;
  showMoney: boolean; deposits: ReturnType<typeof useFleetData>['deposits']; today: string; onOpen: () => void;
}) {
  const ended = d.contract_status === 'ended';
  const call = m?.taken ?? m?.call ?? null;
  const collateral = Number(d.collateral_amount ?? 0);
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="flex-1 min-w-[260px] space-y-3">
        <Fields items={[
          { label: 'Phone', value: <span className="tabular-nums">{d.phone}</span> },
          { label: 'Stage', value: <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: stage.color }} />{stage.label}</span> },
          { label: 'Car', value: <span className="inline-flex items-center gap-1.5"><PlateChip plate={d.vehicle?.plate_number} />{d.vehicle && <span className="text-caption text-fg-muted">{driverShiftShort(d) || 'One shift'}</span>}</span> },
          ...(showMoney ? [
            { label: 'Payment', value: m ? <span className="inline-flex flex-wrap items-center gap-1.5"><StatusPill status={m.status} size="sm" />{m.standing.owes > 0 && !ended && <span className="text-caption">owes <Amount value={m.standing.owes} size="sm" tone="text-danger" /></span>}{m.standing.owes === 0 && m.standing.paidThrough && !ended && <span className="text-caption text-fg-muted">paid to {formatDateLabelSafe(m.standing.paidThrough)}</span>}</span> : 'Not started' },
            { label: 'Next payment', value: m && !ended && m.standing.hasStarted && m.standing.nextDueDate && m.standing.nextDueAmount > 0 ? <span className="tabular-nums">{m.standing.nextDueAmount.toLocaleString('en-US')} RWF <span className={m.standing.nextDueDate <= today ? 'text-attention font-medium' : 'text-fg-muted'}>by {formatDateLabelSafe(m.standing.nextDueDate)}{d.payment_day ? ` · usually ${d.payment_day.slice(0, 3)}` : ''}</span></span> : null },
            { label: 'Last paid', value: m?.last ? <span className="tabular-nums">{formatDateLabelSafe(m.last.date)} · {m.last.amount.toLocaleString('en-US')} RWF{m.last.pending ? <span className="text-attention"> · unconfirmed</span> : ''}</span> : m ? 'Never' : null },
            { label: 'Collateral', value: collateral > 0 ? <span className="tabular-nums">{collateral.toLocaleString('en-US')} RWF <span className="text-fg-muted">· {d.collateral_settled_on ? (Number(d.collateral_kept ?? 0) > 0 ? `${Number(d.collateral_kept).toLocaleString('en-US')} kept` : 'Given back') : d.collateral_date ? `Held since ${formatDateLabelSafe(d.collateral_date)}` : 'Held'}</span></span> : null },
            { label: 'Days lost · 30d', value: m && !ended ? <LostBar n={m.lost30} /> : null },
          ] : []),
          { label: 'Day off', value: paused },
          { label: 'Papers', value: miss ? <Label tone="danger" icon={FileSignature}>{LEGAL_KIND[miss].missing}</Label> : null },
        ]} />
        {showMoney && call && (
          <div>
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1">{m?.taken ? 'Car taken back' : 'Latest call'}</p>
            <CallChip call={call} line={callLine(call, deposits, today)} />
          </div>
        )}
      </div>
      <button className="btn-secondary" onClick={onOpen}>Open driver</button>
    </div>
  );
}
