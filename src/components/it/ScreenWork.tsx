import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Box } from '../../ui/kit';
import { STAGE_OF, isOpen, useItData } from '../../lib/it';

/** App UIs side panel: which product and feature a screen belongs to, how far
 *  that feature is, and the open issues on it — the way back from screens to work. */
export default function ScreenWork({ screenId, sectionId }: { screenId: string; sectionId: string }) {
  const data = useItData();
  if (data.loading) return null;
  const features = data.features.filter((f) => f.screens.includes(screenId));
  const products = data.products.filter((p) => p.ui_sections.includes(sectionId) || features.some((f) => f.product_key === p.key));
  if (!products.length) return null;
  return (
    <Box title="Work on this screen">
      <div className="space-y-3">
        {products.map((p) => {
          const fs = features.filter((f) => f.product_key === p.key);
          return (
            <div key={p.key}>
              <Link to={`/product/products/${p.key}`} className="inline-flex items-center gap-1 text-body font-semibold text-fg hover:underline">{p.name} <ArrowRight size={13} /></Link>
              {fs.length === 0 && <p className="text-caption text-fg-muted mt-0.5">{p.page_only ? 'Designs only for now.' : 'No feature lists this screen yet.'}</p>}
              {fs.map((f) => {
                const done = p.stages.filter((s) => data.ticks.some((t) => t.feature_id === f.id && t.stage === s));
                const issues = data.issues.filter((i) => i.feature_id === f.id && isOpen(i));
                return (
                  <div key={f.id} className="mt-1.5 rounded-[12px] bg-inset px-3 py-2">
                    <Link to={`/product/products/${p.key}?tab=features`} className="text-small font-medium text-fg hover:underline">{f.title}</Link>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {p.stages.map((s) => (
                        <span key={s} className={`text-micro rounded-full px-2 py-0.5 ${done.includes(s) ? 'bg-[#517A4F] text-white' : 'bg-surface-2 text-fg-muted border border-line'}`}>{STAGE_OF[s].label}</span>
                      ))}
                    </div>
                    {issues.map((i) => (
                      <Link key={i.id} to={`/product/issues?issue=${i.id}`} className="block text-caption text-fg-muted hover:text-fg mt-1.5 truncate">
                        <span className="font-mono text-fg-subtle mr-1">KR-{i.id}</span>{i.title}
                      </Link>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </Box>
  );
}
