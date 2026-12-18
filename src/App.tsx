import { lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { ThemeProvider } from './lib/theme';
import EntryPage from './pages/EntryPage';
import SetPasswordPage from './pages/SetPasswordPage';
import OsApp from './os/OsApp';
import LoadingScreen from './components/LoadingScreen';
import PublicSurveyApp from './pages/survey/PublicSurveyApp';
import LoginCodePage from './pages/LoginCodePage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import { useIdleSignOut } from './lib/idle';
import FreshCodeGate from './components/FreshCodeGate';

function AppInner() {
  const { user, profile, loading, signOut, codeOk, recovery } = useAuth();
  // On a shared computer, 1 hour without using it signs the person out (lib/idle.ts).
  useIdleSignOut(!!user && !!codeOk && !recovery, signOut);

  if (loading) return <LoadingScreen />;

  // Not signed in: the entry room (the door into Kivu Daily).
  if (!user) return <EntryPage />;
  // Came from a "choose a new password" email: that first.
  if (recovery) return <ResetPasswordPage />;
  // Password is right; now the 6-digit code from their email.
  if (!codeOk) return <LoginCodePage />;
  if (!profile) return <EntryPage />;

  // Deactivated or terminated: their sign-in is also blocked server-side,
  // but a session opened before that can still be loaded once.
  if (!profile.is_active) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-canvas ">
        <div className="card p-8 max-w-sm text-center">
          <p className="text-ui font-semibold">This account is no longer active</p>
          <p className="text-small text-fg-muted mt-2">If you think this is a mistake, contact Administration.</p>
          <button onClick={signOut} className="btn-primary mt-5">Sign out</button>
        </div>
      </div>
    );
  }

  if (profile.force_password_change) return <SetPasswordPage />;

  return <><OsApp /><FreshCodeGate /></>;
}

// /survey/<token> is a fully public, unauthenticated route for field
// data collectors with no Kivu Daily account at all - checked before
// AuthProvider even mounts, since it must never require a login.
const surveyMatch = window.location.pathname.match(/^\/survey\/([^/]+)/);
// /apply is the public driver application: no login either.
const isApply = /^\/apply\/?$/.test(window.location.pathname);
const ApplyPage = lazy(() => import('./pages/apply/ApplyPage'));
// /receipt/<number>?c=<code>: the public check behind a receipt's QR code, no login.
const receiptMatch = window.location.pathname.match(/^\/receipt\/([^/]+)\/?$/);
const ReceiptCheckPage = lazy(() => import('./pages/apply/ReceiptCheckPage'));
// Dev only: Mr. Kivu's tour for any role without signing in (/?tourpreview=call_center, ?tourpreview=off to end).
const TourPreview = import.meta.env.DEV ? lazy(() => import('./components/welcomeTour/TourPreview')) : null;
function tourPreviewRole(): string | null {
  const q = new URLSearchParams(window.location.search).get('tourpreview');
  if (q === 'off') { sessionStorage.removeItem('kivu-tour-preview'); return null; }
  if (q) sessionStorage.setItem('kivu-tour-preview', q);
  return sessionStorage.getItem('kivu-tour-preview');
}

export default function App() {
  if (surveyMatch) return <PublicSurveyApp token={surveyMatch[1]} />;
  if (isApply) return <Suspense fallback={null}><ApplyPage /></Suspense>;
  if (receiptMatch) return <Suspense fallback={null}><ReceiptCheckPage number={decodeURIComponent(receiptMatch[1])} /></Suspense>;
  if (import.meta.env.DEV && TourPreview) {
    const role = tourPreviewRole();
    if (role) return <ThemeProvider><AuthProvider><Suspense fallback={null}><TourPreview role={role} /></Suspense></AuthProvider></ThemeProvider>;
  }

  return (
    <ThemeProvider>
      <AuthProvider>
        <AppInner />
      </AuthProvider>
    </ThemeProvider>
  );
}
