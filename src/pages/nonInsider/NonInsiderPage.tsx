import { useMemo, useState } from 'react';
import { Users2, CarFront, Coins, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { exemptMap, loadCommissions, summarise } from '../../lib/commissions';
import { kigaliToday } from '../../lib/kigali';
import { addDays } from '../../lib/performance';
import { useAccess } from '../../os/access';
import { Box, Label, rwf } from '../../ui/kit';
import { useAuth } from '../../lib/auth';
import { canEditFleet } from '../../lib/fleet';
import { supabase } from '../../lib/supabase';
import { edgeFunctionError } from '../../lib/edgeFunctions';
import { useNonInsiderData } from '../../lib/nonInsider';
import NonInsiderDriversPage from './NonInsiderDriversPage';
import NonInsiderVehiclesPage from './NonInsiderVehiclesPage';

// Drivers and vehicles get their own sub-tabs here, rather than being
// mixed into one list, so this stays clearly separate from the managed
// (insider) Fleet pages instead of reading like a variant of them.
type Tab = 'drivers' | 'vehicles';

interface SyncResult {
  fetched: number;
  drivers: { created: number; updated: number };
  cars: { created: number; updated: number };
}

export default function NonInsiderPage() {
  const { profile } = useAuth();
  const canEdit = canEditFleet(profile);
  // Sync only refreshes the list from the platform, so Call Center keeps it.
  const canSync = canEdit || profile?.department?.slug === 'call_center';
  const [tab, setTab] = useState<Tab>('drivers');
  const access = useAccess();
  const data = useNonInsiderData();
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [syncError, setSyncError] = useState('');

  const noCarCount = data.drivers.filter((d) => !d.car_id).length;

  const runSync = async () => {
    setSyncing(true);
    setSyncError('');
    setSyncResult(null);
    const { data: result, error } = await supabase.functions.invoke('sync-independent-drivers');
    setSyncing(false);
    if (error || result?.error) {
      setSyncError(result?.error ?? (error ? await edgeFunctionError(error) : 'Sync failed.'));
      return;
    }
    setSyncResult(result as SyncResult);
    data.reload();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between flex-wrap gap-2.5">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><CarFront size={16} className="text-indigo-600 dark:text-indigo-300" /> Non-Insider Fleet</h2>
          <p className="text-caption text-fg-subtle mt-0.5">
            Drivers live on the platform whose car isn't part of our managed fleet - onboarded early to build up visible fleet size. Driver and car are tracked separately so a swap or repossession never needs touching the driver's login.
          </p>
        </div>
        {canSync && (
          <button onClick={runSync} disabled={syncing} className="btn-ghost flex items-center gap-1.5 shrink-0 whitespace-nowrap disabled:opacity-60">
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing…' : 'Sync from Platform'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="card p-3.5 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center shrink-0">
            <Users2 size={16} className="text-indigo-600 dark:text-indigo-300" />
          </div>
          <div>
            <p className="stat-label mb-0.5">Drivers</p>
            <p className="text-xl font-bold leading-none">{data.drivers.length}</p>
          </div>
        </div>
        <div className="card p-3.5 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-50 dark:bg-cyan-500/10 flex items-center justify-center shrink-0">
            <CarFront size={16} className="text-cyan-600 dark:text-cyan-300" />
          </div>
          <div>
            <p className="stat-label mb-0.5">Vehicles</p>
            <p className="text-xl font-bold leading-none">{data.cars.length}</p>
          </div>
        </div>
        <div className="card p-3.5">
          <p className="stat-label mb-0.5">No Car Assigned</p>
          <p className={`text-xl font-bold leading-none ${noCarCount > 0 ? 'text-orange-500' : ''}`}>{noCarCount}</p>
        </div>
      </div>

      {syncResult && (
        <div className="text-caption text-positive bg-positive/10 rounded-lg px-3 py-2">
          Synced {syncResult.fetched} platform drivers - {syncResult.drivers.created} new / {syncResult.drivers.updated} updated,{' '}
          {syncResult.cars.created} new / {syncResult.cars.updated} updated {syncResult.cars.created + syncResult.cars.updated === 1 ? 'vehicle' : 'vehicles'}.
        </div>
      )}
      {syncError && <div className="text-caption text-red-600 bg-red-50 dark:bg-red-500/10 rounded-lg px-3 py-2">{syncError}</div>}

      <div className="flex gap-0.5 p-0.5 bg-inset rounded-lg w-fit">
        <TabButton active={tab === 'drivers'} onClick={() => setTab('drivers')} icon={Users2} label="Drivers" badge={noCarCount} />
        <TabButton active={tab === 'vehicles'} onClick={() => setTab('vehicles')} icon={CarFront} label="Vehicles" />
      </div>

      {access.in('finance') && <CommissionOwed />}

      {tab === 'drivers' && <NonInsiderDriversPage data={data} />}
      {tab === 'vehicles' && <NonInsiderVehiclesPage data={data} />}
    </div>
  );
}

// For Finance (dashboard review, Dec 2026): who owes commission from their cash trips
// of the last 14 days, and whether the Call Center called them. Read-only.
function CommissionOwed() {
  const t = kigaliToday(), from = addDays(t, -14);
  const q = useQuery({ queryKey: ['ni-commission-owed', from], staleTime: 10 * 60_000, queryFn: () => loadCommissions(from, t) });
  const rows = useMemo(() => (q.data ? summarise(q.data.trips, q.data.followups, [], exemptMap(q.data.trips)).drivers.filter((d) => !d.ours && d.owed >= 1) : []), [q.data]);
  return (
    <Box title={`Commission owed · last 14 days${rows.length ? ` · ${rows.length} drivers · ${rwf(rows.reduce((s, r) => s + r.owed, 0))}` : ''}`} icon={Coins} padded={false}
      right={<Link to="/call-center/commissions" className="text-caption link">Follow-up</Link>}>
      {q.isLoading ? <div className="h-20 skeleton rounded m-4" /> : rows.length ? (
        <ul className="divide-y divide-line-muted max-h-[280px] overflow-y-auto">
          {rows.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-2 px-4 py-2 text-small">
              <span className="flex-1 min-w-[180px]"><b>{r.name}</b>{r.phone ? <span className="text-fg-muted"> · {r.phone}</span> : null}</span>
              <span className="tabular-nums font-semibold text-danger">{rwf(r.owed)}</span>
              {r.last ? <Label tone={r.last.outcome === 'paid' ? 'success' : r.last.outcome === 'promised' ? 'attention' : 'neutral'}>Called {r.last.day}: {r.last.outcome.replace(/_/g, ' ')}</Label> : <Label tone="danger">Not called</Label>}
            </li>
          ))}
        </ul>
      ) : <p className="px-4 py-4 text-small text-fg-muted">No Non-Insider driver owes commission from the last 14 days.</p>}
    </Box>
  );
}

function TabButton({ active, onClick, icon: Icon, label, badge }: { active: boolean; onClick: () => void; icon: typeof Users2; label: string; badge?: number }) {
  return (
    <button onClick={onClick} className={`px-3 py-1.5 rounded-md text-small font-medium transition-all flex items-center gap-1.5 ${active ? 'bg-surface-2 text-brand-600 dark:text-brand-300 shadow-sm' : 'text-fg-muted'}`}>
      <Icon size={14} /> {label}
      {!!badge && <span className="text-micro font-bold text-white bg-orange-500 px-1.5 py-0.5 rounded-full">{badge}</span>}
    </button>
  );
}
