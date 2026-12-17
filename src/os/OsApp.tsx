import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { useAccess, Access } from './access';
import { routeTable } from './registry';
import { WorkspaceProvider, usePageTitle } from './workspace';
import { PeekProvider, ENTITY_VIEW } from './peek';
import Shell from './shell/Shell';
import UpdateBanner from './UpdateBanner';
import NotificationPopups from '../components/NotificationPopups';
import { legacyPath } from './legacyLinks';
import { EntityType } from './workspace';

// Kivu OS: one app for the MD and every department, with real addresses.

function PageRoute({ Component, title }: { Component: React.ComponentType; title: string }) {
  usePageTitle(title);
  const { pathname } = useLocation();
  // IT & Product wears the app's own design identity (see .kivu-app in index.css).
  if (pathname === '/product' || pathname.startsWith('/product/')) return <div className="kivu-app contents"><Component /></div>;
  return <Component />;
}

function EntityRoute({ type }: { type: EntityType }) {
  const { id } = useParams();
  const View = ENTITY_VIEW[type];
  return id ? <View key={id} id={id} mode="page" /> : <Navigate to="/" replace />;
}

// Links from emails used ?ticket=<id> and ?page=<key>; send them to the new addresses.
function LegacyLinks({ access }: { access: Access }) {
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => {
    if (loc.pathname !== '/') return;
    const to = legacyPath(loc.search, access.dept);
    if (to) nav(to, { replace: true });
  }, [loc.pathname, loc.search]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function NotFound() {
  usePageTitle('Not found');
  return (
    <div className="max-w-md mx-auto mt-16 card p-8 text-center">
      <Compass size={28} className="mx-auto text-fg-subtle mb-3" />
      <p className="text-title font-semibold">This page isn't here</p>
      <p className="text-body text-fg-muted mt-1">It may have moved in the new Kivu Daily, or you may not have access to it.</p>
      <Link to="/" className="btn-primary mt-5">Go home</Link>
    </div>
  );
}

function OsRoutes() {
  const access = useAccess();
  const routes = useMemo(() => routeTable(access), [access]);
  const canFleet = access.in('fleet', 'it', 'finance');
  // The Call Center reads drivers and cars since the access review (18 Dec 2026): their pages open read-only.
  const canDriverPages = canFleet || access.in('call_center');
  return (
    <WorkspaceProvider>
      <PeekProvider>
        <LegacyLinks access={access} />
        <UpdateBanner />
        <NotificationPopups />
        <Shell access={access}>
          <Routes>
            {routes.map((p) => <Route key={p.path} path={p.path} element={<PageRoute Component={p.component} title={p.label} />} />)}
            {[['/fleet/deposits', '/recovery'], ['/fleet/fines', '/recovery/fines'], ['/fleet/leaderboard', '/recovery/leaderboard'], ['/fleet/car-money', '/recovery/cars'], ['/fleet/fresh-start', '/recovery/weeks']].map(([from, to]) => (
              <Route key={from} path={from} element={<Navigate to={to} replace />} />
            ))}
            {canDriverPages && <Route path="/fleet/drivers/:id" element={<EntityRoute type="driver" />} />}
            {canDriverPages && <Route path="/fleet/cars/:id" element={<EntityRoute type="car" />} />}
            {access.in('finance') && <Route path="/finance/owners/:id" element={<EntityRoute type="owner" />} />}
            {(access.isMd || access.dept === 'finance') && <Route path="/people/:id" element={<EntityRoute type="person" />} />}
            {access.isMd && <Route path="/call-center/agents/:id" element={<EntityRoute type="agent" />} />}
            <Route path="/cases/:id" element={<EntityRoute type="case" />} />
            {access.in('fleet', 'it', 'call_center') && <Route path="/non-insider/:id" element={<EntityRoute type="partner" />} />}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Shell>
      </PeekProvider>
    </WorkspaceProvider>
  );
}

export default function OsApp() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 } } }));
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <OsRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
