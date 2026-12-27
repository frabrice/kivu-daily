import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useApprovals } from './approvals';
import { useFlags } from './driverFlags';
import { usePerformanceData } from './performance';
import { useCommLine } from './messages';
import { useTransportLine } from './transport';
import { useStudio } from './studio';
import { rwf } from '../ui/kit';

const s = (n: number) => (n === 1 ? '' : 's');
export interface YesLine { id: string; title: string; note: string; to: string }

/** What waits for Administration's yes, wherever it was asked (MD, 27 Dec 2026). */
export function useWaitingYes(enabled = true) {
  const studio = useStudio(enabled);
  const money = useApprovals(enabled), flags = useFlags(), data = usePerformanceData().data?.waiting, comm = useCommLine().data, rides = useTransportLine().data;
  const plans = useQuery({
    queryKey: ['studio', 'plans-wait'], enabled, refetchInterval: 120_000,
    queryFn: async () => {
      const n = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => { const r = await q; if (r.error) throw r.error; return r.count ?? 0; };
      const [projects, budgets, changes] = await Promise.all([
        n(supabase.from('it_initiatives').select('id', { count: 'exact', head: true }).eq('status', 'proposed')), n(supabase.from('company_budgets').select('id', { count: 'exact', head: true }).eq('status', 'submitted')),
        n(supabase.from('recovery_adjustments').select('id', { count: 'exact', head: true }).eq('status', 'pending'))]);
      return { projects, budgets, changes };
    },
  });
  const posts = (studio.data?.posts ?? []).filter((p) => p.ask).sort((a, b) => (a.post_date ?? '9').localeCompare(b.post_date ?? '9') || a.ask_at!.localeCompare(b.ask_at!)), films = (studio.data?.films ?? []).filter((f) => f.state === 'asked');
  const cars = (flags.data ?? []).filter((f) => f.step === 'approve'), p = plans.data, texts = comm?.texts_wait ?? 0, answers = comm?.answers_wait ?? 0;
  const moneyNote = [money.sent.length && `${money.sent.length} owner${s(money.sent.length)} to pay`, money.costs.length && `${money.costs.length} expense${s(money.costs.length)}`, money.people.length && `${money.people.length} supplier${s(money.people.length)}`, money.changed.length && 'a changed account', money.claimed.length && `${money.claimed.length} old payment${s(money.claimed.length)}`].filter(Boolean).join(', ');
  const lines: YesLine[] = [
    cars.length > 0 && { id: 'cars', title: `Take ${cars.length === 1 ? 'a car' : `${cars.length} cars`} back?`, note: cars.map((f) => f.driver?.full_name.trim()).join(', '), to: '/call-center/driver-follow-up' },
    money.count > 0 && { id: 'money', title: 'Money of the cars', note: moneyNote, to: '/fleet/approvals' },
    data && data.finance > 0 && { id: 'finance', title: `${data.finance} finance entr${data.finance === 1 ? 'y' : 'ies'}`, note: `${rwf(data.financeAmount)} in all`, to: '/finance/ledger' },
    data && data.deposits > 0 && { id: 'deposits', title: `${data.deposits} deposit${s(data.deposits)} to confirm`, note: 'Money drivers say they paid', to: '/finance/confirmations' },
    data && data.pauses > 0 && { id: 'pauses', title: `${data.pauses} driver${s(data.pauses)} ask${data.pauses === 1 ? 's' : ''} for days off`, note: 'The car rests while they are away', to: '/fleet/days-off' },
    !!p?.changes && { id: 'changes', title: `${p.changes} change${s(p.changes)} to the week’s money`, note: 'Asked by the person who follows the deposits', to: '/recovery' },
    (rides?.md ?? 0) > 0 && { id: 'rides', title: 'The team car leaves Kigali', note: `${rides!.md} ride${s(rides!.md!)}`, to: '/call-center/transport?t=requests' },
    texts > 0 && { id: 'texts', title: `${texts} text${s(texts)} to people`, note: 'Read before it is sent', to: '/call-center/write' },
    answers > 0 && { id: 'answers', title: `${answers} ready answer${s(answers)}`, note: 'For the messages page', to: '/call-center/messages?t=answers' },
    !!p?.budgets && { id: 'budgets', title: `${p.budgets} budget${s(p.budgets)}`, note: 'Sent by a department', to: '/company/budgets' },
    !!p?.projects && { id: 'projects', title: `${p.projects} IT project${s(p.projects)}`, note: 'Proposed by IT', to: '/product/roadmap' },
  ].filter(Boolean) as YesLine[];
  // One that failed to load must not look like "nothing waits".
  return { posts, films, lines, studio: studio.data ?? null, count: posts.length + films.length + lines.length, loading: studio.isLoading || money.loading || plans.isLoading, failed: !!(studio.error || money.error || plans.error || flags.error) };
}
