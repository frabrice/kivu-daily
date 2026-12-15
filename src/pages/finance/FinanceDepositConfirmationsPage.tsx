import { useMemo, useState } from 'react';
import { Main, Num, Table } from '../../ui/Table';
import { Label, UnderlineTabs } from '../../ui/kit';
import { ShieldCheck, Smartphone, Landmark, Ban } from 'lucide-react';
import { useFleetData, formatDateLabelSafe } from '../../lib/fleet';
import { supabase, DriverDeposit } from '../../lib/supabase';
import RejectDepositModal from '../../components/finance/RejectDepositModal';
import { useAuth } from '../../lib/auth';

export default function FinanceDepositConfirmationsPage() {
  const { drivers, deposits, loading, reload } = useFleetData();
  // Only the MD confirms driver payments (MD, 19 Nov 2026); Finance sees what waits.
  const isMd = useAuth().profile?.role === 'managing_director';
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<DriverDeposit | null>(null);
  const [error, setError] = useState('');

  const driverById = useMemo(() => new Map(drivers.map((d) => [d.id, d])), [drivers]);

  const pending = useMemo(
    () => deposits.filter((d) => d.status === 'pending').sort((a, b) => a.paid_date.localeCompare(b.paid_date)),
    [deposits]
  );
  const recentlyConfirmed = useMemo(
    () => deposits.filter((d) => d.status === 'confirmed').sort((a, b) => (b.confirmed_at ?? '').localeCompare(a.confirmed_at ?? '')).slice(0, 15),
    [deposits]
  );

  const confirm = async (dep: DriverDeposit) => {
    setConfirmingId(dep.id);
    setError('');
    const { error: err } = await supabase.rpc('confirm_driver_deposit', { p_deposit_id: dep.id });
    setConfirmingId(null);
    if (err) { setError(err.message); return; }
    reload();
  };

  const [tab, setTab] = useState<'waiting' | 'confirmed'>('waiting');
  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 skeleton rounded-xl" />)}</div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <ShieldCheck size={16} className="text-blue-600 dark:text-blue-300" /> Deposit Confirmations
          {pending.length > 0 && <span className="text-micro font-bold text-white bg-amber-500 px-1.5 py-0.5 rounded-full">{pending.length}</span>}
        </h2>
        <p className="text-caption text-fg-subtle mt-0.5">Every driver payment someone other than Administration records waits here until Administration confirms it.</p>
      </div>

      {error && <div className="text-caption text-red-600 bg-red-50 dark:bg-red-500/10 rounded-lg px-3 py-2">{error}</div>}

      {/* Cleaner tables (MD Dec 2026): what waits and what was confirmed, in two tabs of one table. */}
      <div>
        <UnderlineTabs value={tab} onChange={setTab} tabs={[
          { key: 'waiting', label: 'Waiting', count: pending.length, tone: 'danger' },
          { key: 'confirmed', label: 'Recently confirmed', count: recentlyConfirmed.length },
        ]} />
        <Table
          rows={tab === 'waiting' ? pending : recentlyConfirmed}
          rowKey={(d) => d.id}
          pageKey={tab === 'waiting' ? 'deposit-confirm' : 'deposit-confirmed'}
          resetKey={tab}
          noun="payments"
          empty={tab === 'waiting' ? { icon: ShieldCheck, title: 'Nothing waiting on confirmation.' } : 'No payment confirmed yet.'}
          columns={[
            {
              key: 'driver', header: 'Driver',
              cell: (dep) => {
                const driver = driverById.get(dep.driver_id);
                return <Main title={driver?.full_name ?? 'Unknown driver'} sub={`${driver?.vehicle?.plate_number ?? 'No car'} · ${formatDateLabelSafe(dep.paid_date)}`} />;
              },
            },
            {
              key: 'method', header: 'Paid by', hide: 'sm',
              cell: (dep) => (
                <span className="inline-flex items-center gap-1.5 text-fg-muted whitespace-nowrap">
                  {dep.payment_method === 'momo' ? <Smartphone size={13} /> : <Landmark size={13} />}
                  {dep.payment_method === 'momo' ? 'MoMo' : dep.bank_name}
                </span>
              ),
            },
            { key: 'amount', header: 'Amount', align: 'right', cell: (dep) => <Num value={dep.amount.toLocaleString('en-US')} sub="RWF" /> },
            {
              key: 'status', header: 'Status',
              cell: (dep) => dep.status === 'confirmed' ? <Label tone="success" icon={ShieldCheck}>Confirmed</Label> : <Label tone="attention">Awaiting Administration</Label>,
            },
          ]}
          actions={tab === 'waiting' && isMd ? (dep) => (
            <span className="inline-flex items-center gap-1">
              <button onClick={() => setRejecting(dep)} disabled={confirmingId === dep.id} className="btn-ghost text-danger whitespace-nowrap disabled:opacity-50" aria-label="Reject">
                <Ban size={13} /><span className="hidden sm:inline">Reject</span>
              </button>
              <button onClick={() => confirm(dep)} disabled={confirmingId === dep.id} className="btn-primary whitespace-nowrap disabled:opacity-50">
                {confirmingId === dep.id ? 'Confirming…' : 'Confirm'}
              </button>
            </span>
          ) : undefined}
        />
      </div>

      {rejecting && (
        <RejectDepositModal
          depositId={rejecting.id}
          driverName={driverById.get(rejecting.driver_id)?.full_name ?? 'Unknown driver'}
          amount={rejecting.amount}
          date={rejecting.paid_date}
          onClose={() => setRejecting(null)}
          onRejected={() => { setRejecting(null); reload(); }}
        />
      )}
    </div>
  );
}
