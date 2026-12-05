import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, BookOpen, Coins, Landmark, Receipt, Scale, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { addDays, today } from '../../lib/performance';
import { rwf, rwfShort } from '../../ui/kit';
import FinanceOverview from '../os/FinanceOverview';
import { River } from './visuals';
import { Action, Hero, HomeLayout, Theme } from './shell';

const THEME: Theme = { bg: 'linear-gradient(135deg,#0C2A22 0%,#103629 55%,#164535 100%)', accent: '#7FD6A8', soft: 'rgba(214,240,226,.78)' };

const ACTIONS: Action[] = [
  { label: 'Ledger', hint: 'Record money in or out', icon: BookOpen, to: '/finance/ledger' },
  { label: 'Confirmations', hint: 'Driver deposits to confirm', icon: BadgeCheck, to: '/finance/confirmations' },
  { label: 'Reconciliation', hint: 'Bank against the books', icon: Scale, to: '/finance/reconciliation' },
  { label: 'Bank accounts', hint: 'Balances', icon: Landmark, to: '/finance/accounts' },
  { label: 'Revenue', hint: 'What Kivu Ride earned', icon: Coins, to: '/finance/revenue' },
  { label: 'Invoices', hint: 'Company accounts', icon: Receipt, to: '/trips/invoices' },
];

interface Tx { transaction_date: string; amount: number; direction: 'in' | 'out'; status: string; transfer_group_id: string | null }

// Finance: every franc in and out, on time and accounted for. The hero's river
// is the last two weeks: money in above the line, money out below.
export default function FinanceHome() {
  const t = today(), from = addDays(t, -13);
  const q = useQuery({
    queryKey: ['home-fin', t], refetchInterval: 5 * 60_000,
    queryFn: async () => ((await supabase.from('finance_transactions').select('transaction_date, amount, direction, status, transfer_group_id').gte('transaction_date', from).neq('status', 'rejected')).data as Tx[] | null) ?? [],
  });
  const tx = (q.data ?? []).filter((x) => !x.transfer_group_id);
  const days = Array.from({ length: 14 }, (_, i) => addDays(from, i));
  const sum = (d: string, dir: 'in' | 'out') => tx.filter((x) => x.transaction_date === d && x.direction === dir).reduce((a, x) => a + Number(x.amount), 0);
  const inn = days.map((d) => sum(d, 'in')), out = days.map((d) => sum(d, 'out'));
  const week = days.slice(-7);
  const in7 = week.reduce((a, d) => a + sum(d, 'in'), 0), out7 = week.reduce((a, d) => a + sum(d, 'out'), 0);
  const waiting = tx.filter((x) => x.status === 'pending' || x.status === 'checked');
  const story = q.isLoading ? 'Adding it up…'
    : <><span style={{ color: THEME.accent }}>RWF {rwfShort(in7)} in</span>, RWF {rwfShort(out7)} out this week.{waiting.length ? ` ${waiting.length} payment${waiting.length === 1 ? '' : 's'} wait for a check or approval.` : ' Nothing waits for approval.'}</>;
  return (
    <HomeLayout theme={THEME} actions={ACTIONS} overviewTitle="Finance right now"
      hero={<Hero theme={THEME} dept="Finance" icon={Wallet} mission="Every franc in and out is recorded, checked, approved and matched to the bank, so the company always knows where it stands."
        story={story}
        stats={[
          { label: 'In · 7 days', value: rwfShort(in7), sub: rwf(in7), to: '/finance/ledger' },
          { label: 'Out · 7 days', value: rwfShort(out7), sub: in7 - out7 >= 0 ? `+${rwfShort(in7 - out7)} net` : `${rwfShort(in7 - out7)} net`, to: '/finance/ledger' },
          { label: 'Waiting', value: waiting.length, sub: waiting.length ? rwf(waiting.reduce((a, x) => a + Number(x.amount), 0)) : 'All approved', to: '/finance/ledger' },
        ]}
        visual={<River inn={inn} out={out} accent={THEME.accent} warm="#F2A65A" />} />}
      overview={<FinanceOverview />} />
  );
}
