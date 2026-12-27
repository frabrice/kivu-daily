import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useMyOpenTicketCount } from '../lib/callTickets';
import { useUnreadComments } from '../lib/hooks';
import { useCarFollowupCount } from '../lib/nonInsider';
import { useAuth } from '../lib/auth';
import { Access } from './access';
import { BadgeKey } from './registry';
import { LegalDoc, missingForDriver, missingForOwner, missingInspection } from '../lib/legalDocs';
import type { Driver, Vehicle } from '../lib/supabase';
import { kigaliToday as kTodayFast } from '../lib/kigali';
import { computeMissing, loadMissingData } from '../lib/missing';

const head = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
const today = () => kTodayFast();

// Live counters for the rail and sidebars. Cheap head-only counts,
// refreshed every minute and whenever the window regains focus.
export function useBadges(a: Access): Partial<Record<BadgeKey, number>> {
  const { profile } = useAuth();
  const myCases = useMyOpenTicketCount(profile?.id);
  const unreadComments = useUnreadComments(a.isMd ? profile : null);
  const carFollowups = useCarFollowupCount(a.in('fleet', 'it'));
  const q = useQuery({
    queryKey: ['os-badges', profile?.id, a.isMd, a.dept, a.plan],
    enabled: !!profile,
    refetchInterval: 60_000,
    queryFn: async () => {
      const [pendingPauses, openIssues, pendingFinance, myOpenTasks, pendingDeposits, itInbox, itProposed, planBudgets] = await Promise.all([
        a.in('fleet', 'finance', 'it') ? head(supabase.from('driver_pauses').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending')) : 0,
        a.in('it') ? head(supabase.from('it_issues').select('id', { count: 'exact', head: true }).eq('priority', 'p0').not('status', 'in', '(done,wont_do)')) : 0,
        a.in('finance') ? head(supabase.from('finance_transactions').select('id', { count: 'exact', head: true }).in('status', ['pending', 'checked'])) : 0,
        head(supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('user_id', profile!.id).eq('date', today()).eq('completed', false)),
        a.in('fleet', 'finance', 'it') || a.isMd ? head(supabase.from('driver_deposits').select('id', { count: 'exact', head: true }).eq('status', 'pending')) : 0,
        a.in('it') ? head(supabase.from('it_inbox').select('id', { count: 'exact', head: true }).eq('status', 'new')) : 0,
        // Projects waiting for the MD's decision.
        a.isMd ? head(supabase.from('it_initiatives').select('id', { count: 'exact', head: true }).eq('status', 'proposed')) : 0,
        // Budgets waiting for approval (MD and full plan access).
        a.plan === 'full' ? head(supabase.from('company_budgets').select('id', { count: 'exact', head: true }).eq('status', 'submitted')) : 0,
      ]);
      return { pendingPauses, openIssues, pendingFinance, myOpenTasks, overdueDeposits: pendingDeposits, itInbox, itProposed, planBudgets };
    },
  });
  // Papers and reviews read whole lists and change a few times a day:
  // counted every 5 minutes, and when the window comes back after a minute.
  const papers = useQuery({
    queryKey: ['os-badges-papers', profile?.id, a.isMd, a.dept],
    enabled: !!profile && (a.isMd || a.in('fleet', 'it', 'finance')),
    refetchInterval: 5 * 60_000, staleTime: 60_000,
    queryFn: async () => {
      // Contract papers missing: drivers (Fleet/IT/MD) and owners (Finance/MD).
      let missingContracts = 0, missingAgreements = 0;
      const wantDrivers = a.in('fleet', 'it'), wantOwners = a.in('finance');
      if (wantDrivers || wantOwners) {
        const [docs, drivers, vehicles] = await Promise.all([
          supabase.from('contract_documents').select('kind, driver_id, owner_id, vehicle_id, period_start, check_state'),
          wantDrivers ? supabase.from('drivers').select('id, contract_status, vehicle_id, start_date') : Promise.resolve({ data: [] }),
          supabase.from('vehicles').select('id, brand_new, owner_id, operation_start_date'),
        ]);
        const d = (docs.data ?? []) as LegalDoc[];
        if (wantDrivers) missingContracts = ((drivers.data ?? []) as Driver[]).filter((x) => missingForDriver(x, d)).length
          + ((vehicles.data ?? []) as Vehicle[]).filter((v) => missingInspection(v, d)).length;
        if (wantOwners) {
          const v = (vehicles.data ?? []) as Vehicle[];
          missingAgreements = [...new Set(v.map((x) => x.owner_id).filter(Boolean) as string[])].filter((o) => missingForOwner(o, v, d)).length;
        }
      }
      // Driver Adjust (MD): entries others recorded, plus drivers not confirmed yet.
      let driverAdjust = 0;
      if (a.isMd) {
        const [deposits, fines, finePays, drv, reviews] = await Promise.all([
          head(supabase.from('driver_deposits').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
          head(supabase.from('driver_fines').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
          head(supabase.from('driver_fine_payments').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
          supabase.from('drivers').select('id, contract_status, balance_adjustments').neq('contract_status', 'ended'),
          supabase.from('driver_money_reviews').select('driver_id'),
        ]);
        const reviewed = new Set(((reviews.data ?? []) as { driver_id: string }[]).map((r) => r.driver_id));
        const list = (drv.data ?? []) as Pick<Driver, 'id' | 'balance_adjustments'>[];
        driverAdjust = deposits + fines + finePays
          + list.reduce((t, d) => t + (d.balance_adjustments ?? []).filter((x) => x.status === 'pending').length, 0)
          + list.filter((d) => !reviewed.has(d.id)).length;
      }
      // Admin -> Missing (MD): cars, owners and drivers on contract with something missing.
      const missing = a.isMd ? computeMissing(await loadMissingData()).filter((r) => !r.ended).length : 0;
      return { missingContracts, missingAgreements, driverAdjust, missing };
    },
  });
  return { myCases, unreadComments, carFollowups, ...(q.data ?? {}), ...(papers.data ?? {}) };
}
