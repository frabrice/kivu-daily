import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { OwnerPay, useExpenses, useOwnerPays, useSuppliers } from './fleetMoney';
import { kigaliToday } from './kigali';

/** Everything of the fleet's money that waits for Administration's yes. */
export function useApprovals(enabled: boolean) {
  const owners = useOwnerPays(null, enabled), expenses = useExpenses(kigaliToday(), enabled), suppliers = useSuppliers(enabled);
  const o = owners.data ?? [];
  const sent = o.filter((x) => x.item?.status === 'sent'), claimed = o.filter((x) => x.item?.status === 'claimed');
  const changed = o.filter((x: OwnerPay) => x.item?.status === 'approved' && x.item.pay_to !== x.pay_to);
  const costs = (expenses.data ?? []).filter((e) => e.status === 'waiting');
  // A new supplier with an expense waiting is answered with that expense.
  const people = (suppliers.data ?? []).filter((s) => s.new_pay || (s.status === 'waiting' && !costs.some((e) => e.supplier_id === s.id)));
  return {
    sent, claimed, changed, costs, people, loading: owners.isLoading || expenses.isLoading || suppliers.isLoading, error: owners.error ?? expenses.error ?? suppliers.error,
    count: (sent.length ? 1 : 0) + (claimed.length ? 1 : 0) + changed.length + costs.length + people.length,
  };
}

export interface BankAccount { id: string; name: string; bank: string | null; expected: number | null; last: { shown: number; expected: number | null; note: string | null; at: string } | null }
export const useBankBoard = (enabled = true) => useQuery({
  queryKey: ['bank-board'], enabled,
  queryFn: async () => { const { data, error } = await supabase.rpc('bank_board'); if (error) throw error; return (data ?? []) as BankAccount[]; },
});
