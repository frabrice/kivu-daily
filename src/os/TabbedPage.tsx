import { ComponentType, LazyExoticComponent, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Access, useAccess } from './access';
import { UnderlineTabs } from '../ui/kit';

// Two pages that were next to each other in a menu, as one page with tabs
// (dashboard review, Dec 2026: a shorter Call Center menu). The tab is in
// the address (?tab=...), so the old addresses can open the right tab.

export interface TabPage { key: string; label: string; component: LazyExoticComponent<ComponentType>; can?: (a: Access) => boolean }

export function tabbed(tabs: TabPage[], first: string): ComponentType {
  return function TabbedPage() {
    const access = useAccess();
    const [params, setParams] = useSearchParams();
    const mine = tabs.filter((t) => !t.can || t.can(access));
    const want = params.get('tab') ?? first;
    const cur = mine.find((t) => t.key === want) ?? mine[0];
    if (!cur) return null;
    const Page = cur.component;
    return (
      <div>
        {mine.length > 1 && (
          <UnderlineTabs tabs={mine.map((t) => ({ key: t.key, label: t.label }))} value={cur.key}
            onChange={(k) => { const n = new URLSearchParams(params); n.set('tab', k); setParams(n, { replace: true }); }} />
        )}
        <Suspense fallback={<div className="h-28 skeleton rounded-card" />}><Page key={cur.key} /></Suspense>
      </div>
    );
  };
}
