import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { Eye, X } from 'lucide-react';

// Each department's own home. People with no department keep the general home.
const HOMES: Record<string, { label: string; C: ReturnType<typeof lazy> }> = {
  it: { label: 'IT & Product', C: lazy(() => import('./ItHome')) },
  call_center: { label: 'Call Center', C: lazy(() => import('./CallCenterHome')) },
  fleet: { label: 'Fleet', C: lazy(() => import('./FleetHome')) },
  finance: { label: 'Finance', C: lazy(() => import('./FinanceHome')) },
  marketing_sales_bd: { label: 'Growth', C: lazy(() => import('./GrowthHome')) },
};
export const DEPT_HOMES = Object.entries(HOMES).map(([key, h]) => ({ key, label: h.label }));
export const hasDeptHome = (dept: string | null | undefined) => !!dept && dept in HOMES;

const Loading = () => <div className="space-y-3"><div className="h-72 skeleton rounded-[26px]" />{[0, 1].map((i) => <div key={i} className="h-24 skeleton rounded-card" />)}</div>;

export default function DeptHome({ dept, viewing }: { dept: string; viewing?: boolean }) {
  const h = HOMES[dept];
  return (
    <>
      {viewing && (
        <div className="mb-3 flex items-center gap-2 rounded-[12px] bg-inset px-3 py-2 text-small">
          <Eye size={14} className="text-fg-muted" /><span className="flex-1">You are seeing the <b>{h.label}</b> home as its team sees it. Numbers are live; your own tasks show in "You today".</span>
          <Link to="/" className="btn-ghost p-1.5" aria-label="Back to the Command Center"><X size={14} /></Link>
        </div>
      )}
      <Suspense fallback={<Loading />}><h.C /></Suspense>
    </>
  );
}
