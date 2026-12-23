import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase, Profile } from './supabase';
import { getViewAs, setViewAs, ViewAs } from './viewAsStore';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  // The person whose dashboard this is. Normally the signed-in person; when
  // the MD opens someone's dashboard (Admin > Open a dashboard) it is that
  // person, so every page shows what they see. realProfile is always the
  // signed-in person, viewing says whose dashboard is open.
  profile: Profile | null;
  realProfile: Profile | null;
  viewing: ViewAs | null;
  openDashboard: (profileId: string) => Promise<string | null>;
  closeDashboard: () => Promise<void>;
  loading: boolean;
  signOut: () => Promise<void>;
  // Ends every sign-in of this person, on every device.
  signOutEverywhere: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  // Has this sign-in entered its 6-digit code? null while checking.
  codeOk: boolean | null;
  codeEntered: () => Promise<void>;
  // Opened from a "choose a new password" email link.
  recovery: boolean;
  recoveryDone: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const [viewed, setViewed] = useState<Profile | null>(null);
  const [viewing, setViewing] = useState<ViewAs | null>(null);
  const [codeOk, setCodeOk] = useState<boolean | null>(null);
  const [recovery, setRecovery] = useState(() => /type=recovery/.test(window.location.hash));

  // A password alone does not open Kivu Daily: the sign-in must also have
  // entered the 6-digit code sent to the person (server rule: login_ok).
  const checkCode = async () => {
    const { data, error } = await supabase.rpc('login_ok');
    const ok = !error && data === true;
    setCodeOk(ok);
    // On an own device each visit starts the 30 days again (server rule: login_touch).
    if (ok) void supabase.rpc('login_touch').then(() => undefined);
    return ok;
  };

  const loadProfile = async (uid: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('*, department:departments(*)')
      .eq('id', uid)
      .maybeSingle();
    const me = data as Profile | null;
    setProfile(me);
    // Only the MD can be in someone's dashboard.
    const v = getViewAs();
    if (v && me?.role === 'managing_director') {
      const { data: t } = await supabase.from('profiles').select('*, department:departments(*)').eq('id', v.id).maybeSingle();
      if (t) {
        setViewed({ ...(t as Profile), force_password_change: false });
        setViewing(v);
        return;
      }
    }
    if (v) setViewAs(null);
    setViewed(null);
    setViewing(null);
  };

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session?.user) {
        if (await checkCode()) await loadProfile(data.session.user.id);
      }
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, sess) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      // A refreshed token keeps the same sign-in, so nothing to check again.
      if (event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') { setSession(sess); return; }
      (async () => {
        setSession(sess);
        if (sess?.user) {
          if (await checkCode()) await loadProfile(sess.user.id);
          else setProfile(null);
        } else {
          setProfile(null);
          setCodeOk(null);
        }
        setLoading(false);
      })();
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    const v = getViewAs();
    if (v) { await supabase.rpc('view_as_end', { p_session: v.session }); setViewAs(null); }
    await supabase.auth.signOut();
    // Mr. Kivu's chat stays with the person, not the computer (shared Call Center desks).
    try { sessionStorage.removeItem('mrkivu.chat'); } catch { /* blocked */ }
    setProfile(null);
    setViewed(null);
    setViewing(null);
    setSession(null);
  };

  const signOutEverywhere = async () => {
    await supabase.rpc('sign_out_everywhere');
    await supabase.auth.signOut({ scope: 'global' }).catch(() => undefined);
    await signOut();
  };

  // Each switch reloads the app so no page keeps data from the other person.
  const openDashboard = async (profileId: string) => {
    const { data, error } = await supabase.rpc('view_as_start', { p_target: profileId });
    if (error || !data) return error?.message ?? 'Could not open it';
    const { data: t } = await supabase.from('profiles').select('full_name').eq('id', profileId).maybeSingle();
    setViewAs({ id: profileId, name: ((t as { full_name: string } | null)?.full_name ?? 'Them').trim(), session: data as string });
    window.location.assign('/');
    return null;
  };
  const closeDashboard = async () => {
    const v = getViewAs();
    if (v) await supabase.rpc('view_as_end', { p_session: v.session });
    setViewAs(null);
    window.location.assign('/admin/dashboards');
  };

  const refreshProfile = async () => {
    if (session?.user && codeOk) await loadProfile(session.user.id);
  };
  const codeEntered = async () => {
    setCodeOk(true);
    const { data } = await supabase.auth.getUser();
    if (data.user) await loadProfile(data.user.id);
  };
  const recoveryDone = () => {
    setRecovery(false);
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, profile: viewed ?? profile, realProfile: profile, viewing, openDashboard, closeDashboard, loading, signOut: viewing ? closeDashboard : signOut, signOutEverywhere, refreshProfile, codeOk, codeEntered, recovery, recoveryDone }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
