import { useMemo, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeAccess } from '../../os/access';
import { WorkspaceProvider } from '../../os/workspace';
import { PeekProvider } from '../../os/peek';
import Shell from '../../os/shell/Shell';
import type { Profile } from '../../lib/supabase';

// DEV ONLY (App.tsx loads it only when import.meta.env.DEV): the real shell
// with a made-up person of any role, to walk through Mr. Kivu's tour
// without signing in. Open /?tourpreview=call_center (or fleet, finance,
// it, marketing_sales_bd, social_media, admin, md); ?tourpreview=off ends it.
// Nothing here reads or writes data as anyone.

export const PREVIEW_KEY = 'kivu-tour-preview';

const NAMES: Record<string, string> = {
  md: 'KAYITESI Claire', call_center: 'UWASE Aline', fleet: 'MUGISHA Eric', finance: 'MUKAMANA Grace',
  it: 'HABIMANA Jean', marketing_sales_bd: 'IRADUKUNDA Diane', social_media: 'KEZA Ange', admin: 'NSHUTI Paul',
};

export default function TourPreview({ role }: { role: string }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 0 } } }));
  const md = role === 'md';
  const access = useMemo(() => {
    const profile = {
      id: '00000000-0000-0000-0000-000000000000', full_name: NAMES[role] ?? 'Preview Person', email: null,
      role: md ? 'managing_director' : 'employee', department_id: null, avatar_url: null, is_active: true, terminated_at: null,
      responsibility_label: null, force_password_change: false, last_comment_seen_at: null, created_at: '', updated_at: '',
      department: md ? null : { id: role, name: role, slug: role, created_at: '' },
    } as Profile;
    return makeAccess(profile, {}, md ? { access: 'full', department_slug: null } : null);
  }, [role, md]);
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <WorkspaceProvider>
          <PeekProvider>
            <Shell access={access}>
              <Routes>
                <Route path="*" element={
                  <div className="card p-6 max-w-xl">
                    <p className="text-ui font-semibold">Tour preview: {role}</p>
                    <p className="text-body text-fg-muted mt-1">Dev only. Pages are empty here; the tour points at the real menus. Open Mr. Kivu and press the map button, or add ?tour=1.</p>
                  </div>
                } />
              </Routes>
            </Shell>
          </PeekProvider>
        </WorkspaceProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
