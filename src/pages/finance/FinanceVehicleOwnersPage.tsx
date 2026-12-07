import { useMemo, useState } from 'react';
import {
  Car, UserPlus, Wallet, Users2, Landmark, TrendingUp, Clock3, ChevronLeft, ChevronRight, X, CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useFinanceData, STATUS_META, fmt, sumWhere } from '../../lib/finance';
import { supabase, Vehicle, VehicleOwner, FinanceTransaction, FinanceTransactionStatus } from '../../lib/supabase';
import { todayStr, startOfWeek, addDays, dateStr } from '../../lib/utils';
import { formatDateLabelSafe } from '../../lib/fleet';
import KpiTile from '../../components/KpiTile';
import DataTable from '../../components/DataTable';
import { Pager, usePaged } from '../../ui/Pager';
import { missingForOwner, useLegalDocs } from '../../lib/legalDocs';
import { Label, Tone } from '../../ui/kit';
import { Fields, Main, Num, SearchBox, Table, TableBar } from '../../ui/Table';
import { matches } from '../../ui/match';
import SearchableSelect from '../../components/SearchableSelect';
import VehicleOwnerDrawer from '../../components/finance/VehicleOwnerDrawer';
import OnboardVehicleOwnerDrawer from '../../components/finance/OnboardVehicleOwnerDrawer';
import VehicleOwnerProfilePage from './VehicleOwnerProfilePage';
import { useNavigate } from 'react-router-dom';

type Tab = 'owners' | 'payments';

const STATUS_FILTERS: { key: FinanceTransactionStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All statuses' },
  { key: 'pending', label: 'Pending' },
  { key: 'posted', label: 'Posted' },
  { key: 'rejected', label: 'Rejected' },
];

function weekStartOf(dateISO: string): string {
  return dateStr(startOfWeek(new Date(`${dateISO}T00:00:00`)));
}

function weekLabel(weekStart: string): string {
  const start = new Date(`${weekStart}T00:00:00`);
  const end = addDays(start, 6);
  const sameYear = start.getFullYear() === end.getFullYear();
  const startLabel = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endLabel = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
  return `Week of ${startLabel} – ${endLabel}, ${end.getFullYear()}`;
}

const PAYMENT_DAY_LABEL: Record<string, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday',
  friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
};

// A row is "onboarding-related" if it was auto-loaded by onboard_vehicle_owner()
// or confirm_onboarding_fee(): the onboarding fee itself, the recurring
// monthly management fee, or the three one-time setup costs (device,
// branding, uniforms). These need a human to confirm/approve before they
// count as real money - see the SQL migration for how each auto-loads.
function isActionable(t: FinanceTransaction): boolean {
  if (t.status !== 'pending' || !t.system_generated || !t.linked_vehicle_id) return false;
  if (t.type === 'onboarding_fee') return true;
  if (t.type === 'revenue' && t.description?.startsWith('Monthly management fee')) return true;
  if (t.type === 'supplier_payment' && /^(Device cost|Branding cost|Uniforms)/.test(t.description ?? '')) return true;
  return false;
}

// Car-management money, per car: two shift drivers pay 360,000/week into
// BK (the existing driver_deposits system), of which the owner gets a
// flat daily rate x 6 days/week from I&M (240,000/week default, but set
// per car - some pay more) and Kivu keeps whatever's left as margin in
// Equity, plus a separate 30,000/month management fee. Both the margin
// and the fee are schedule-driven (sync_vehicle_obligations, called on
// every Finance load). Two tabs: Owners (who they are, their bank and
// contract details) and Payments (everything that needs Finance's
// confirmation or approval - the weekly payout, plus onboarding money).
export default function FinanceVehicleOwnersPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { vehicles, owners, transactions, loading, reload } = useFinanceData();
  const canEdit = profile?.role === 'managing_director' || profile?.department?.slug === 'finance';

  const [tab, setTab] = useState<Tab>('owners');
  const [ownerDrawer, setOwnerDrawer] = useState<{ owner: VehicleOwner | null; startEditing: boolean } | null>(null);
  const [onboardVehicle, setOnboardVehicle] = useState<Vehicle | null>(null);
  // Keyed by id (not the object itself) so the profile page stays live -
  // e.g. reflects a schedule just set on it - instead of freezing on the
  // snapshot that was current when it was opened.
  const [viewingOwnerId, setViewingOwnerId] = useState<string | null>(null);
  const viewingOwner = viewingOwnerId ? owners.find((o) => o.id === viewingOwnerId) ?? null : null;

  const managedVehicles = useMemo(() => vehicles.filter((v) => v.owner_id), [vehicles]);
  const unassignedVehicles = useMemo(() => vehicles.filter((v) => !v.owner_id), [vehicles]);

  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-28 skeleton rounded-xl" />)}</div>;

  if (viewingOwner) {
    return (
      <>
        <VehicleOwnerProfilePage
          owner={viewingOwner}
          vehicles={vehicles}
          transactions={transactions}
          canEdit={canEdit}
          onBack={() => setViewingOwnerId(null)}
          onEditOwner={() => setOwnerDrawer({ owner: viewingOwner, startEditing: true })}
          reload={reload}
        />
        {ownerDrawer && (
          <VehicleOwnerDrawer
            owner={ownerDrawer.owner}
            startEditing={ownerDrawer.startEditing}
            canEdit={canEdit}
            onClose={() => setOwnerDrawer(null)}
            onSaved={reload}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between flex-wrap gap-2.5">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><Car size={16} className="text-amber-600 dark:text-amber-300" /> Vehicle Owners</h2>
          <p className="text-caption text-fg-subtle mt-0.5">Who owns each managed car, and their weekly payout (I&M) plus Kivu's management margin (Equity).</p>
        </div>
        {canEdit && (
          <button onClick={() => setOwnerDrawer({ owner: null, startEditing: true })} className="btn-ghost flex items-center gap-1.5 whitespace-nowrap">
            <UserPlus size={14} /> Add Owner
          </button>
        )}
      </div>

      <div className="flex gap-0.5 p-0.5 bg-inset rounded-lg w-fit">
        <button
          onClick={() => setTab('owners')}
          className={`px-3 py-1.5 rounded-md text-small font-medium transition-all ${tab === 'owners' ? 'bg-surface-2 text-brand-600 dark:text-brand-300 shadow-sm' : 'text-fg-muted'}`}
        >
          Owners
        </button>
        <button
          onClick={() => setTab('payments')}
          className={`px-3 py-1.5 rounded-md text-small font-medium transition-all ${tab === 'payments' ? 'bg-surface-2 text-brand-600 dark:text-brand-300 shadow-sm' : 'text-fg-muted'}`}
        >
          Payments
        </button>
      </div>

      {tab === 'owners' && (
        <OwnersTab
          owners={owners}
          vehicles={vehicles}
          managedVehicles={managedVehicles}
          unassignedVehicles={unassignedVehicles}
          canEdit={canEdit}
          onViewOwner={(o) => navigate(`/finance/owners/${o.id}`)}
          onOnboardVehicle={setOnboardVehicle}
        />
      )}

      {tab === 'payments' && (
        <PaymentsTab
          owners={owners}
          managedVehicles={managedVehicles}
          transactions={transactions}
          canEdit={canEdit}
          reload={reload}
        />
      )}

      {ownerDrawer && (
        <VehicleOwnerDrawer
          owner={ownerDrawer.owner}
          startEditing={ownerDrawer.startEditing}
          canEdit={canEdit}
          onClose={() => setOwnerDrawer(null)}
          onSaved={reload}
        />
      )}

      {onboardVehicle && (
        <OnboardVehicleOwnerDrawer
          vehicle={onboardVehicle}
          owners={owners}
          onClose={() => setOnboardVehicle(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

function OwnersTab({
  owners, vehicles, managedVehicles, unassignedVehicles, canEdit, onViewOwner, onOnboardVehicle,
}: {
  owners: VehicleOwner[];
  vehicles: Vehicle[];
  managedVehicles: Vehicle[];
  unassignedVehicles: Vehicle[];
  canEdit: boolean;
  onViewOwner: (o: VehicleOwner) => void;
  onOnboardVehicle: (v: Vehicle) => void;
}) {
  const legal = useLegalDocs();
  const [ownerSearch, setOwnerSearch] = useState('');
  const shownOwners = owners.filter((o) => matches(ownerSearch, o.full_name, o.phone, o.email, ...vehicles.filter((v) => v.owner_id === o.id).map((v) => v.plate_number)));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <KpiTile icon={Users2} label="Owners On File" value={String(owners.length)} color="amber" />
        <KpiTile icon={Car} label="Managed Cars" value={String(managedVehicles.length)} color="amber" />
        <KpiTile icon={Car} label="Needs An Owner" value={String(unassignedVehicles.length)} tone={unassignedVehicles.length > 0 ? 'negative' : undefined} color="amber" />
      </div>

      {unassignedVehicles.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-caption font-semibold text-fg-muted ">Needs an Owner</p>
          <div className="space-y-1.5">
            {unassignedVehicles.map((v) => (
              <div key={v.id} className="card p-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-small font-medium">{v.plate_number}</p>
                  <p className="text-micro text-fg-subtle">{v.make} {v.model}</p>
                </div>
                {canEdit && (
                  <button onClick={() => onOnboardVehicle(v)} className="btn-primary shrink-0 whitespace-nowrap">
                    Onboard Vehicle Owner
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-caption font-semibold text-fg-muted ">Owners Directory</p>
        <Table
          rows={shownOwners}
          rowKey={(o) => o.id}
          pageKey="owners-directory"
          resetKey={ownerSearch}
          noun="owners"
          empty={{ icon: Users2, title: owners.length ? 'No owner matches.' : 'No vehicle owners on file yet.' }}
          toolbar={<TableBar search={<SearchBox value={ownerSearch} onChange={setOwnerSearch} placeholder="Search name, phone or plate" />} />}
          columns={[
            {
              key: 'owner', header: 'Owner',
              cell: (o) => <Main title={o.full_name} sub={o.phone}
                tags={!legal.loading && missingForOwner(o.id, vehicles, legal.docs) ? <Label tone="danger" title="Agreement missing">Agreement</Label> : undefined} />,
            },
            {
              key: 'cars', header: 'Cars', hide: 'sm',
              cell: (o) => {
                const owned = vehicles.filter((v) => v.owner_id === o.id);
                if (owned.length === 0) return <span className="text-fg-subtle">—</span>;
                const since = owned.map((v) => v.operation_start_date).filter(Boolean).sort()[0];
                return (
                  <div className="min-w-0">
                    <p className="font-mono text-small truncate">{owned.map((v) => v.plate_number).join(' · ')}</p>
                    {since && <p className="text-caption text-fg-muted">since {formatDateLabelSafe(since)}</p>}
                  </div>
                );
              },
            },
            {
              key: 'bank', header: 'Bank', hide: 'md',
              cell: (o) => o.bank_name ? (
                <div className="min-w-0">
                  <p className="flex items-center gap-1 truncate"><Landmark size={11} className="text-fg-subtle shrink-0" />{o.bank_name}</p>
                  {o.account_number && <p className="text-caption text-fg-muted tabular-nums truncate">{o.account_number}</p>}
                </div>
              ) : <span className="text-fg-subtle">—</span>,
            },
            { key: 'day', header: 'Pay day', hide: 'lg', cell: (o) => o.payment_day ? PAYMENT_DAY_LABEL[o.payment_day] : <span className="text-fg-subtle">—</span> },
          ]}
          expand={(o) => {
            const owned = vehicles.filter((v) => v.owner_id === o.id);
            return (
              <div className="flex flex-wrap items-start gap-4">
                <div className="flex-1 min-w-[260px]">
                  <Fields items={[
                    { label: 'Phone', value: <span className="tabular-nums">{o.phone}</span> },
                    { label: 'Email', value: o.email ?? '—' },
                    { label: 'Pay day', value: o.payment_day ? PAYMENT_DAY_LABEL[o.payment_day] : '—' },
                    { label: 'Bank account', value: o.bank_name ? `${o.bank_name}${o.account_number ? ` · ${o.account_number}` : ''}` : '—' },
                    { label: owned.length === 1 ? 'Car' : 'Cars', value: owned.length ? <span className="block space-y-0.5">{owned.map((v) => <span key={v.id} className="block"><span className="font-mono">{v.plate_number}</span>{v.operation_start_date && <span className="text-fg-muted"> · since {formatDateLabelSafe(v.operation_start_date)}</span>}</span>)}</span> : '—' },
                  ]} />
                </div>
                <button className="btn-secondary" onClick={() => onViewOwner(o)}>Open owner</button>
              </div>
            );
          }}
        />
      </div>
    </div>
  );
}

const STATUS_TONE: Record<string, Tone> = { pending: 'attention', checked: 'info', approved: 'accent', posted: 'success', rejected: 'danger' };

function PaymentsTab({
  owners, managedVehicles, transactions, canEdit, reload,
}: {
  owners: VehicleOwner[];
  managedVehicles: Vehicle[];
  transactions: FinanceTransaction[];
  canEdit: boolean;
  reload: () => void;
}) {
  const [ownerFilter, setOwnerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<FinanceTransactionStatus | 'all'>('all');
  const [weekFilter, setWeekFilter] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const rows = useMemo(() => transactions.filter((t) => t.type === 'vehicle_owner_payment'), [transactions]);
  const actionable = useMemo(
    () => transactions.filter(isActionable).sort((a, b) => a.transaction_date.localeCompare(b.transaction_date)),
    [transactions],
  );
  const ownerOptions = useMemo(() => [...owners].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((o) => ({ id: o.id, label: o.full_name })), [owners]);
  const vehicleOwnerId = (t: FinanceTransaction) => managedVehicles.find((v) => v.id === t.linked_vehicle_id)?.owner_id ?? '';

  const thisWeekStart = dateStr(startOfWeek(new Date()));
  const thisMonth = todayStr().slice(0, 7);
  const pendingTotal = sumWhere(rows.filter((t) => t.status === 'pending'), 'vehicle_owner_payment', 'out');
  const paidThisMonth = sumWhere(rows.filter((t) => t.status === 'posted' && t.transaction_date.slice(0, 7) === thisMonth), 'vehicle_owner_payment', 'out');
  const marginThisWeek = transactions
    .filter((t) => t.type === 'management_margin' && weekStartOf(t.transaction_date) === thisWeekStart)
    .reduce((s, t) => s + t.amount, 0);

  const filteredRows = useMemo(() => rows.filter((t) => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (weekFilter && weekStartOf(t.transaction_date) !== weekFilter) return false;
    if (ownerFilter && vehicleOwnerId(t) !== ownerFilter) return false;
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, statusFilter, weekFilter, ownerFilter, managedVehicles]);

  const weeks = useMemo(() => {
    const map = new Map<string, FinanceTransaction[]>();
    for (const t of filteredRows) {
      const wk = weekStartOf(t.transaction_date);
      if (!map.has(wk)) map.set(wk, []);
      map.get(wk)!.push(t);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([weekStart, txs]) => ({
        weekStart,
        txs: [...txs].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date)),
        total: sumWhere(txs, 'vehicle_owner_payment', 'out'),
      }));
  }, [filteredRows]);

  const shiftWeek = (dir: 1 | -1) => {
    const base = weekFilter ?? thisWeekStart;
    setWeekFilter(dateStr(addDays(new Date(`${base}T00:00:00`), dir * 7)));
  };

  const payOwner = async (txId: string) => {
    setPayingId(txId);
    setError('');
    const { error: err } = await supabase.rpc('mark_vehicle_owner_payment_paid', { p_transaction_id: txId });
    setPayingId(null);
    if (err) { setError(err.message); return; }
    reload();
  };

  const actOn = async (t: FinanceTransaction) => {
    setActingId(t.id);
    setError('');
    const rpc = t.type === 'onboarding_fee' ? 'confirm_onboarding_fee' : 'approve_pending_transaction';
    const { error: err } = await supabase.rpc(rpc, { p_transaction_id: t.id });
    setActingId(null);
    if (err) { setError(err.message); return; }
    reload();
  };

  const pgWeeks = usePaged(weeks, { key: 'owner-payment-weeks' });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile icon={CheckCircle2} label="Needs Your Action" value={String(actionable.length)} tone={actionable.length > 0 ? 'negative' : undefined} color="amber" />
        <KpiTile icon={Wallet} label="Pending Payouts" value={fmt(pendingTotal)} tone={pendingTotal > 0 ? 'negative' : undefined} color="amber" />
        <KpiTile icon={Clock3} label="Paid This Month" value={fmt(paidThisMonth)} tone="positive" color="amber" />
        <KpiTile icon={TrendingUp} label="This Week's Margin" value={fmt(marginThisWeek)} tone="positive" color="amber" />
      </div>

      {error && <div className="text-caption text-red-600 bg-red-50 dark:bg-red-500/10 rounded-lg px-3 py-2">{error}</div>}

      {actionable.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-caption font-semibold text-fg-muted ">Needs Your Action</p>
          <p className="text-micro text-fg-subtle -mt-1">Auto-loaded onboarding fees and setup costs — confirm the fee once it's actually landed, approve costs once they're actually paid.</p>
          <DataTable
            rows={actionable}
            keyFn={(t) => t.id}
            columns={[
              { header: 'What', render: (t) => <Main title={t.description ?? '—'} sub={`${formatDateLabelSafe(t.transaction_date)} · ${t.linked_vehicle?.plate_number ?? 'No car'}`} /> },
              { header: 'Account', hide: 'md', render: (t) => <span className="text-fg-muted">{t.account?.name ?? '—'}</span> },
              { header: 'Amount', align: 'right', render: (t) => <Num value={`${t.direction === 'in' ? '+' : '−'}${fmt(t.amount)}`} tone={t.direction === 'in' ? 'success' : undefined} /> },
              {
                header: '',
                className: 'text-right',
                render: (t) => (
                  canEdit ? (
                    <button onClick={() => actOn(t)} disabled={actingId === t.id} className="btn-primary text-caption px-2.5 py-1.5 disabled:opacity-50">
                      {actingId === t.id ? 'Working…' : t.type === 'onboarding_fee' ? 'Confirm' : 'Approve'}
                    </button>
                  ) : null
                ),
              },
            ]}
          />
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex gap-0.5 p-0.5 bg-inset rounded-lg w-fit">
          <button
            onClick={() => setWeekFilter(null)}
            className={`px-2.5 py-1.5 rounded-md text-caption font-medium transition-all ${!weekFilter ? 'bg-surface-2 text-brand-600 dark:text-brand-300 shadow-sm' : 'text-fg-muted'}`}
          >
            All Time
          </button>
          <button
            onClick={() => setWeekFilter(weekFilter ?? thisWeekStart)}
            className={`px-2.5 py-1.5 rounded-md text-caption font-medium transition-all ${weekFilter ? 'bg-surface-2 text-brand-600 dark:text-brand-300 shadow-sm' : 'text-fg-muted'}`}
          >
            By Week
          </button>
        </div>

        {weekFilter && (
          <div className="flex items-center gap-1">
            <button onClick={() => shiftWeek(-1)} className="btn-ghost p-1.5"><ChevronLeft size={14} /></button>
            <span className="text-caption font-medium whitespace-nowrap px-1">{weekLabel(weekFilter)}</span>
            <button onClick={() => shiftWeek(1)} className="btn-ghost p-1.5"><ChevronRight size={14} /></button>
            {weekFilter !== thisWeekStart && (
              <button onClick={() => setWeekFilter(thisWeekStart)} className="text-micro text-brand-600 dark:text-brand-300 underline underline-offset-2 ml-1">This week</button>
            )}
          </div>
        )}

        <div className="w-48">
          <SearchableSelect options={ownerOptions} value={ownerFilter} onChange={setOwnerFilter} placeholder="Choose an owner…" emptyLabel="No owners found" />
        </div>

        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as FinanceTransactionStatus | 'all')} className="input w-auto">
          {STATUS_FILTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>

        {ownerFilter && (
          <button onClick={() => setOwnerFilter('')} className="btn-ghost p-1.5" title="Clear owner filter"><X size={14} /></button>
        )}
      </div>

      {filteredRows.length === 0 && (
        <div className="card p-12 text-center">
          <Wallet size={26} className="text-fg-subtle mx-auto mb-2" />
          <p className="text-small text-fg-subtle">{rows.length === 0 ? 'No owner payments logged yet.' : 'No payments match this filter.'}</p>
        </div>
      )}

      {pgWeeks.rows.map((week) => (
        <div key={week.weekStart} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <p className="text-caption font-semibold text-fg-muted ">{weekLabel(week.weekStart)}</p>
            <p className="text-caption text-fg-subtle">{week.txs.length} payment{week.txs.length === 1 ? '' : 's'} · <span className="font-medium">{fmt(week.total)}</span></p>
          </div>
          <DataTable
            rows={week.txs}
            keyFn={(t) => t.id}
            columns={[
              { header: 'Owner', render: (t) => <Main title={owners.find((o) => o.id === vehicleOwnerId(t))?.full_name ?? '—'} sub={`${t.linked_vehicle?.plate_number ?? 'No car'} · ${formatDateLabelSafe(t.transaction_date)}`} /> },
              { header: 'Status', render: (t) => <Label tone={STATUS_TONE[t.status] ?? 'neutral'}>{STATUS_META[t.status].label}</Label> },
              { header: 'Amount', align: 'right', render: (t) => <Num value={`−${fmt(t.amount)}`} /> },
              {
                header: '',
                className: 'text-right',
                render: (t) => (
                  canEdit && t.status === 'pending' ? (
                    <button onClick={() => payOwner(t.id)} disabled={payingId === t.id} className="btn-primary text-caption px-2.5 py-1.5 disabled:opacity-50">
                      {payingId === t.id ? 'Confirming…' : 'Confirm Paid'}
                    </button>
                  ) : null
                ),
              },
            ]}
          />
        </div>
      ))}
      <Pager pager={pgWeeks.pager} noun="weeks" />
    </div>
  );
}
