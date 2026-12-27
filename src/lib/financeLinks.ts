import type { Document, Driver, FinanceAccount, FinanceTransaction, Profile, Vehicle } from './supabase';

// Each transaction only carries ids; the account, car, driver, people and
// paper behind them are already in the same load, so they are joined here
// instead of being sent again with every transaction.
export interface LinkLists { accounts: FinanceAccount[]; vehicles: Vehicle[]; drivers: Driver[]; people: Profile[]; documents: Document[] }
export function linkTransactions(tx: FinanceTransaction[], l: LinkLists): FinanceTransaction[] {
  const by = <T extends { id: string }>(list: T[]) => {
    const m = new Map(list.map((x) => [x.id, x]));
    return (id: string | null | undefined): T | null => (id ? m.get(id) ?? null : null);
  };
  const acc = by(l.accounts), car = by(l.vehicles), drv = by(l.drivers), who = by(l.people), doc = by(l.documents);
  return tx.map((t) => ({
    ...t, account: acc(t.account_id), linked_vehicle: car(t.linked_vehicle_id), linked_driver: drv(t.linked_driver_id),
    preparer: who(t.prepared_by), checker: who(t.checked_by), approver: who(t.approved_by), supporting_document: doc(t.supporting_document_id),
  }));
}
