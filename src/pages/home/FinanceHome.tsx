import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, BookOpen, Coins, Landmark, Receipt, Scale, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { addDays, today } from '../../lib/performance';
import { rwfShort } from '../../ui/kit';
import FinanceOverview from '../os/FinanceOverview';
import { River } from './visuals';
import FinanceDesk, { useFinanceDesk } from './FinanceDesk';
import { Action, Hero, HomeLayout, Theme, APP_THEME } from './shell';

const THEME: Theme = APP_THEME;

const ACTIONS: Action[] = [
  { label: 'Ledger', hint: 'Record money in or out', icon: BookOpen, to: '/finance/ledger' },
  { label: 'Confirmations', hint: 'Driver deposits to confirm', icon: BadgeCheck, to: '/finance/confirmations' },
  { label: 'Reconciliation', hint: 'Bank against the books', icon: Scale, to: '/finance/reconciliation' },
  { label: 'Bank accounts', hint: 'Balances', icon: Landmark, to: '/finance/accounts' },
  { label: 'Revenue', hint: 'What Kivu Ride earned', icon: Coins, to: '/finance/revenue' },
  { label: 'Recovery', hint: 'Drivers this week, day by day', icon: Scale, to: '/recovery' },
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
  const desk = useFinanceDesk();
  const story = desk.loading ? 'Adding it up…'
    : <><span style={{ color: THEME.accent }}>RWF {rwfShort(desk.cash)} in the bank.</span> RWF {rwfShort(desk.owed.total)} is owed to us, RWF {rwfShort(desk.owe)} we still have to pay.{desk.waitingCount ? ` ${desk.waitingCount} thing${desk.waitingCount === 1 ? '' : 's'} wait on Finance.` : ''}</>;
  return (
    <HomeLayout theme={THEME} actions={ACTIONS} overviewTitle="The money desk"
      hero={<Hero theme={THEME} dept="Finance" icon={Wallet} mission="Every franc in and out is recorded, checked, approved and matched to the bank, so the company always knows where it stands."
        story={story}
        stats={[
          { label: 'Cash now', value: rwfShort(desk.cash), sub: `${desk.accounts.length} account${desk.accounts.length === 1 ? '' : 's'}`, to: '/finance/accounts' },
          { label: 'Owed to us', value: rwfShort(desk.owed.total), sub: desk.owed.b30p ? `${rwfShort(desk.owed.b30p)} over 30 days` : 'Nothing over 30 days', to: '/recovery' },
          { label: 'This week', value: `+${rwfShort(in7)}`, sub: `${rwfShort(out7)} out · ${in7 - out7 >= 0 ? '+' : ''}${rwfShort(in7 - out7)} net`, to: '/finance/ledger' },
        ]}
        visual={<River inn={inn} out={out} accent={THEME.accent} warm="#F2A65A" />} />}
      overview={<><FinanceDesk desk={desk} /><h2 className="section-title mt-8 mb-3">Fleet money, car by car</h2><FinanceOverview /></>} />
  );
}
