import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { dayLabel, type ItProduct, type ProductStats } from '../../lib/it';
import { GreenBar, ProductMark, StageBars, StatusTag } from './brand';

// One product at a glance: how far along it is, by stage, and the work open on it.
export function ProductCard({ p, s, compact }: { p: ItProduct; s: ProductStats; compact?: boolean }) {
  return (
    <Link to={`/product/products/${p.key}`} className="card block p-4 hover:border-line-strong transition-colors group">
      <div className="flex items-start gap-3">
        <ProductMark k={p.key} size={compact ? 36 : 42} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-body font-semibold truncate">{p.name}</h3>
            <StatusTag status={p.status} />
          </div>
          {!compact && p.tagline && <p className="text-small text-fg-muted mt-0.5 line-clamp-2">{p.tagline}</p>}
        </div>
        <ChevronRight size={18} className="text-[#C4C8CF] group-hover:text-fg-muted mt-1 shrink-0" />
      </div>
      {p.page_only ? (
        <p className="text-small text-fg-muted mt-3">Designs only for now · {s.open ? `${s.open} open issue${s.open === 1 ? '' : 's'}` : 'no work planned yet'}</p>
      ) : (
        <>
          <div className="flex items-end justify-between gap-3 mt-3.5 mb-1.5">
            <span className="text-[28px] leading-none font-semibold tabular-nums">{s.pct}<span className="text-body text-fg-muted font-medium">%</span></span>
            <span className="text-caption text-fg-muted text-right">{s.featuresDone}/{s.features} features complete<br />{s.open} open · {s.active} in progress</span>
          </div>
          <GreenBar pct={s.pct} />
          {!compact && <div className="mt-3"><StageBars s={s} compact /></div>}
          {!compact && <p className="text-caption text-fg-muted mt-2.5">{s.finish ? `At this pace: done around ${dayLabel(s.finish, true)}` : s.remaining === 0 ? 'Every feature is live' : 'Expected finish shows once stages start ticking'}</p>}
        </>
      )}
    </Link>
  );
}
