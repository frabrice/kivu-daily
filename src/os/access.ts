import { useMemo } from 'react';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { useDuties } from '../lib/callTickets';
import { Profile } from '../lib/supabase';
import { useShared } from '../lib/shared';

// Who is looking: role, department and the named duties they hold. Every
// module and page in the registry decides visibility from this alone.
export interface Access {
  profile: Profile | null;
  isMd: boolean;
  dept: string | null;
  duties: Set<string>;
  loaded: boolean; // the duties have arrived (they come a moment after the profile)
  in: (...depts: string[]) => boolean;
  // Company plan: 'full' (MD, owners) or 'department' (a department head).
  plan: 'full' | 'department' | null;
  planDept: string | null;
  // Areas the MD opened to this person outside their department (access_grants).
  grants: Set<string>;
}

export interface PlanMembership { access: 'full' | 'department'; department_slug: string | null }

export function makeAccess(profile: Profile | null, duties: Record<string, { profile_id: string | null }>, plan: PlanMembership | null = null, grants: string[] = []): Access {
  const isMd = profile?.role === 'managing_director';
  const dept = profile?.department?.slug ?? null;
  const mine = new Set(Object.entries(duties).filter(([, d]) => d.profile_id && d.profile_id === profile?.id).map(([k]) => k));
  return {
    profile, isMd, dept, duties: mine, loaded: Object.keys(duties).length > 0, in: (...depts) => isMd || (!!dept && depts.includes(dept)),
    plan: isMd ? 'full' : plan?.access ?? null, planDept: isMd ? null : plan?.department_slug ?? null,
    grants: new Set(grants),
  };
}

const NO_PLAN: { member: PlanMembership | null } = { member: null };
function usePlanMembership(profileId: string | undefined) {
  return useShared(profileId ? `plan:${profileId}` : null, async () => {
    const { data, error } = await supabase.from('company_plan_members').select('access, department_slug').eq('profile_id', profileId!).maybeSingle();
    return error ? null : { member: (data as PlanMembership | null) ?? null };
  }, NO_PLAN).member;
}

const NO_GRANTS: string[] = [];
function useGrants(profileId: string | undefined) {
  return useShared(profileId ? `grants:${profileId}` : null, async () => {
    const { data, error } = await supabase.from('access_grants').select('area').eq('profile_id', profileId!);
    return error ? null : ((data ?? []) as { area: string }[]).map((x) => x.area);
  }, NO_GRANTS);
}

export function useAccess(): Access {
  const { profile } = useAuth();
  const duties = useDuties();
  const plan = usePlanMembership(profile?.id);
  const grants = useGrants(profile?.id);
  return useMemo(() => makeAccess(profile, duties, plan, grants), [profile, duties, plan, grants]);
}
