import { useState, useMemo } from 'react';
import { Pager, usePaged } from '../../ui/Pager';
import { Search, Plus, Receipt, Car } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { useFleetData, formatDateLabelSafe, canEditFleet, fineAmountPaid, fineStatus, FINE_STATUS_STYLE, fineStatusLabel, fineKindLabel, AWAITING_MD, FineStatus } from '../../lib/fleet';
import { Label } from '../../ui/kit';
import { DriverFine } from '../../lib/supabase';
import ViewToggle, { ViewMode } from '../../components/ViewToggle';
import { FilterChips, Main, Num, Table, TableBar } from '../../ui/Table';
import EntryActions from '../../components/EntryActions';
import FineDrawer from '../../components/fleet/FineDrawer';
import LogFinePaymentDrawer from '../../components/fleet/LogFinePaymentDrawer';
import { EntityLink } from '../../os/EntityLink';
import FineFollowUp from '../../components/fleet/FineFollowUp';
import ExportButton from '../../components/fleet/ExportButton';

interface FineDrawerState { fine: DriverFine | null; startEditing: boolean }

interface FleetFinesPageProps { data?: ReturnType<typeof useFleetData> }

export default function FleetFinesPage({ data }: FleetFinesPageProps = {}) {
  return data ? <FleetFinesPageView data={data} /> : <FleetFinesPageWithData />;
}

function FleetFinesPageWithData() {
  return <FleetFinesPageView data={useFleetData()} />;
}

function FleetFinesPageView({ data }: { data: ReturnType<typeof useFleetData> }) {
  const { profile } = useAuth();
  const { drivers, vehicles, fines, finePayments, loading, reload } = data;
  // Fines are recorded by Recovery: Fleet, Finance, IT, anyone the MD gave
  // Recovery to, and the MD (MD, 14 Dec 2026). The database allows the same.
  const access = useAccess();
  const canEdit = canEditFleet(profile) || access.in('finance') || access.grants.has('recovery') || access.duties.has('fines_tracker');
  const [view, setView] = useState<ViewMode>('cards');
  const [search, setSearch] = useState('');
  const [fineDrawer, setFineDrawer] = useState<FineDrawerState | null>(null);
  const [loggingPaymentFor, setLoggingPaymentFor] = useState<DriverFine | null>(null);

  const filteredFines = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return fines;
    return fines.filter((f) =>
      f.driver?.full_name.toLowerCase().includes(q) || (f.charged_to === 'company' && 'company kivu ride'.includes(q)) || f.vehicle?.plate_number.toLowerCase().includes(q)
    );
  }, [fines, search]);

  // The table's payment filter (cleaner tables, MD Dec 2026).
  const [payFilter, setPayFilter] = useState<'all' | FineStatus>('all');
  const fineStatusOf = (f: DriverFine) => fineStatus(f.amount, fineAmountPaid(f.id, finePayments));
  const tableFines = payFilter === 'all' ? filteredFines : filteredFines.filter((f) => fineStatusOf(f) === payFilter);

  const pgFilteredFines = usePaged(filteredFines, { key: 'fines-cards' });
  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-28 skeleton rounded-xl" />)}</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2.5">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><Receipt size={16} className="text-blue-600 dark:text-blue-300" /> Fines</h2>
          <p className="text-caption text-fg-subtle mt-0.5">Traffic and disciplinary fines, on a driver or on the company, with the car involved.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewToggle value={view} onChange={setView} />
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or plate" className="input pl-8 w-full sm:w-52" />
          </div>
          <ExportButton initial="fines" />
          {canEdit && (
            <button onClick={() => setFineDrawer({ fine: null, startEditing: true })} className="btn-primary flex items-center gap-1.5 whitespace-nowrap">
              <Plus size={14} /> Add Fine
            </button>
          )}
        </div>
      </div>

      <FineFollowUp fines={filteredFines} payments={finePayments} />

      {view === 'cards' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {pgFilteredFines.rows.map((f) => {
            const amountPaid = fineAmountPaid(f.id, finePayments);
            const status = fineStatus(f.amount, amountPaid);
            const statusStyle = FINE_STATUS_STYLE[status];
            return (
              <div
                key={f.id}
                onClick={() => setFineDrawer({ fine: f, startEditing: false })}
                className={`card p-4 text-left cursor-pointer hover:shadow-md hover:border-brand/30 transition-all border ${statusStyle.border}`}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <p className="text-small font-semibold">{f.amount.toLocaleString()} RWF{f.kind !== 'fine' && <span className="font-normal text-fg-muted"> · {fineKindLabel(f.kind)}</span>}</p>
                  <EntryActions
                    onView={() => setFineDrawer({ fine: f, startEditing: false })}
                    onEdit={() => setFineDrawer({ fine: f, startEditing: true })}
                    canEdit={canEdit}
                  />
                </div>
                <p className="text-caption text-fg-muted ">{f.charged_to === 'company' ? <span className="font-medium">Company pays (Kivu Ride)</span> : f.driver?.full_name ?? 'Unknown driver'}</p>
                <p className="text-micro text-fg-subtle flex items-center gap-1 mt-0.5">
                  <Car size={10} /> {f.vehicle?.plate_number ?? 'No vehicle on file'}
                </p>
                <p className="text-micro text-fg-subtle mt-1.5 flex items-center gap-1.5">{formatDateLabelSafe(f.fine_date)}{f.status === 'pending' && <Label tone="attention">{AWAITING_MD}</Label>}</p>
                {f.reason && <p className="text-caption text-fg-muted mt-1.5 line-clamp-2">{f.reason}</p>}
                <div className="flex items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-line-muted ">
                  <span className={`inline-flex items-center gap-1.5 text-micro font-medium px-2 py-0.5 rounded-full ${statusStyle.badge}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} /> {fineStatusLabel(status, f.amount, amountPaid)}
                  </span>
                  {canEdit && status !== 'paid' && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setLoggingPaymentFor(f); }}
                      className="btn-ghost text-brand-600 dark:text-brand-300 text-micro px-2 py-1"
                    >
                      Log Payment
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <Pager pager={pgFilteredFines.pager} noun="fines" className="col-span-full" />
          {filteredFines.length === 0 && (
            <div className="card p-10 text-center col-span-full">
              <Receipt size={26} className="text-fg-subtle mx-auto mb-2" />
              <p className="text-small text-fg-subtle">No fines logged yet.</p>
            </div>
          )}
        </div>
      )}

      {view === 'table' && (
        <Table
          rows={tableFines}
          rowKey={(f) => f.id}
          pageKey="fines-table"
          resetKey={`${search}${payFilter}`}
          noun="fines"
          empty={{ icon: Receipt, title: fines.length ? 'No fine matches.' : 'No fines logged yet.' }}
          onRowClick={(f) => setFineDrawer({ fine: f, startEditing: false })}
          toolbar={<TableBar chips={<FilterChips value={payFilter} onChange={setPayFilter} items={[
            { key: 'all', label: 'All', n: filteredFines.length },
            { key: 'unpaid', label: 'Unpaid', n: filteredFines.filter((f) => fineStatusOf(f) === 'unpaid').length },
            { key: 'partial', label: 'Part paid', n: filteredFines.filter((f) => fineStatusOf(f) === 'partial').length },
            { key: 'paid', label: 'Paid', n: filteredFines.filter((f) => fineStatusOf(f) === 'paid').length },
          ]} />} />}
          columns={[
            {
              key: 'driver', header: 'Driver',
              cell: (f) => (
                <Main title={f.charged_to === 'company' ? 'Company pays (Kivu Ride)' : f.driver && f.driver_id ? <span onClick={(e) => e.stopPropagation()}><EntityLink type="driver" id={f.driver_id} label={f.driver.full_name} /></span> : 'Unknown'}
                  sub={<>{f.vehicle && f.vehicle_id ? <span onClick={(e) => e.stopPropagation()}><EntityLink type="car" id={f.vehicle_id} label={f.vehicle.plate_number} className="font-mono" /></span> : 'No car'} · {formatDateLabelSafe(f.fine_date)}</>}
                  tags={f.status === 'pending' ? <Label tone="attention">{AWAITING_MD}</Label> : undefined} />
              ),
            },
            { key: 'reason', header: 'Reason', hide: 'md', cell: (f) => <p className="max-w-xs truncate text-fg-muted" title={f.reason ?? undefined}>{f.reason ?? '—'}</p> },
            { key: 'amount', header: 'Amount', align: 'right', cell: (f) => <Num value={f.amount.toLocaleString('en-US')} sub={f.kind !== 'fine' ? fineKindLabel(f.kind) : 'RWF'} /> },
            {
              key: 'payment', header: 'Payment',
              cell: (f) => {
                const amountPaid = fineAmountPaid(f.id, finePayments);
                const status = fineStatus(f.amount, amountPaid);
                return <Label tone={status === 'paid' ? 'success' : status === 'partial' ? 'attention' : 'danger'}>{status === 'partial' ? `${amountPaid.toLocaleString('en-US')} paid` : fineStatusLabel(status, f.amount, amountPaid)}</Label>;
              },
            },
          ]}
          actions={(f) => (
            <span className="inline-flex items-center gap-1">
              {canEdit && fineStatusOf(f) !== 'paid' && <button onClick={() => setLoggingPaymentFor(f)} className="btn-ghost text-caption px-2 py-1 hidden sm:inline-flex">Log payment</button>}
              <EntryActions
                onView={() => setFineDrawer({ fine: f, startEditing: false })}
                onEdit={() => setFineDrawer({ fine: f, startEditing: true })}
                canEdit={canEdit}
              />
            </span>
          )}
        />
      )}

      {fineDrawer && (
        <FineDrawer
          fine={fineDrawer.fine}
          startEditing={fineDrawer.startEditing}
          drivers={drivers}
          vehicles={vehicles}
          payments={finePayments}
          canEdit={canEdit}
          onClose={() => setFineDrawer(null)}
          onSaved={reload}
        />
      )}

      {loggingPaymentFor && (
        <LogFinePaymentDrawer
          fine={loggingPaymentFor}
          remaining={Math.max(loggingPaymentFor.amount - fineAmountPaid(loggingPaymentFor.id, finePayments), 0)}
          onClose={() => setLoggingPaymentFor(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}
