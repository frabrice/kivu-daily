import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarClock, Clapperboard, Image as ImageIcon, Plus, Target, TrendingUp } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { today } from '../../lib/performance';
import { Box, EmptyState, Label } from '../../ui/kit';
import { Constellation } from './visuals';
import { Action, Hero, HomeLayout, Theme, APP_THEME } from './shell';
import { CompanyTrend, RiderGrowth } from '../../components/marketing/GrowthNumbers';

const THEME: Theme = APP_THEME;

const ACTIONS: Action[] = [
  { label: 'New campaign', hint: 'A goal, dates, an owner', icon: Plus, to: '/growth/campaigns?new=1' },
  { label: 'Campaigns', hint: 'What is running', icon: Target, to: '/growth/campaigns' },
  { label: 'Follow-ups', hint: 'Who to call back', icon: CalendarClock, to: '/growth/follow-ups' },
  { label: 'Team posts', hint: 'Post of the week', icon: Clapperboard, to: '/growth/posts' },
  { label: 'Content calendar', hint: 'Posts and stories', icon: ImageIcon, to: '/growth/content' },
];

interface Campaign { id: string; name: string; goal: string | null; status: string; start_date: string | null; end_date: string | null }
interface Contact { id: string; campaign_id: string | null; org_name: string | null; contact_person: string | null; stage: string | null; next_follow_up: string | null }

// Growth: more riders, more partners, more companies on Kivu Ride. The hero's
// sky has a star for every campaign and organisation we are talking to.
export default function GrowthHome() {
  const t = today();
  const q = useQuery({
    queryKey: ['home-growth'], refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const [c, k, b] = await Promise.all([
        supabase.from('campaigns').select('id, name, goal, status, start_date, end_date').order('created_at', { ascending: false }),
        supabase.from('contacts').select('id, campaign_id, org_name, contact_person, stage, next_follow_up'),
        supabase.from('business_clients').select('name, status'),
      ]);
      return { campaigns: (c.data as Campaign[] | null) ?? [], contacts: (k.data as Contact[] | null) ?? [], companies: (b.data as { name: string; status: string }[] | null) ?? [] };
    },
  });
  const campaigns = q.data?.campaigns ?? [], contacts = q.data?.contacts ?? [], companies = q.data?.companies ?? [];
  const live = campaigns.filter((c) => c.status === 'active' || ((c.start_date ?? '') <= t && (c.end_date ?? '9999') >= t && c.status !== 'completed' && c.status !== 'cancelled'));
  const due = contacts.filter((x) => x.next_follow_up && x.next_follow_up <= t).sort((a, b) => (a.next_follow_up ?? '').localeCompare(b.next_follow_up ?? ''));
  const stars = [
    ...companies.map((c) => ({ label: c.name, big: true })),
    ...live.map((c) => ({ label: c.name, big: true })),
    ...contacts.slice(0, 14).map((x) => ({ label: x.org_name ?? x.contact_person ?? 'Contact' })),
  ];
  const story = q.isLoading ? 'Reading the sky…'
    : live.length
      ? <>{live.length} campaign{live.length === 1 ? '' : 's'} running, <span style={{ color: THEME.accent }}>{contacts.length} organisations</span> in talks.{due.length ? ` ${due.length} want a call back today.` : ''}</>
      : <>No campaign is running yet. <span style={{ color: THEME.accent }}>Start the first one</span> and every partner you talk to lights up here.</>;
  return (
    <HomeLayout theme={THEME} actions={ACTIONS} overviewTitle="Growth right now"
      hero={<Hero theme={THEME} dept="Marketing, Sales & BD" icon={TrendingUp} mission="We bring more riders, partners and companies to Kivu Ride: campaigns with a goal, every conversation followed up, and a story people want to share."
        story={story}
        stats={[
          { label: 'Campaigns live', value: live.length, sub: `${campaigns.length} in total`, to: '/growth/campaigns' },
          { label: 'In talks', value: contacts.length, sub: 'organisations', to: '/growth/campaigns' },
          { label: 'Call back today', value: due.length, sub: due[0] ? (due[0].org_name ?? due[0].contact_person ?? '') : 'Nobody waiting', to: '/growth/follow-ups' },
        ]}
        visual={<Constellation stars={stars.length ? stars : [{ label: 'Your first campaign', big: true }]} accent={THEME.accent} />} />}
      overview={
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Box title="Campaigns" icon={Target} padded={false} right={<Link to="/growth/campaigns" className="text-caption link">All</Link>}>
            {campaigns.length ? (
              <ul className="divide-y divide-line-muted">
                {campaigns.slice(0, 8).map((c) => (
                  <li key={c.id}><Link to="/growth/campaigns" className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover">
                    <span className="flex-1 min-w-0"><span className="block text-small font-medium truncate">{c.name}</span><span className="block text-caption text-fg-muted truncate">{c.goal ?? 'No goal written'} · {contacts.filter((x) => x.campaign_id === c.id).length} contacts</span></span>
                    <Label tone={live.includes(c) ? 'success' : 'neutral'}>{live.includes(c) ? 'Live' : c.status}</Label>
                  </Link></li>
                ))}
              </ul>
            ) : <EmptyState icon={Target} title="No campaigns yet" body="A campaign has a goal, dates and an owner; its contacts and follow-ups hang off it." action={<Link to="/growth/campaigns?new=1" className="btn-primary"><Plus size={14} /> New campaign</Link>} />}
          </Box>
          <Box title="Follow-ups due" icon={CalendarClock} padded={false} right={<Link to="/growth/follow-ups" className="text-caption link">All</Link>}>
            {due.length ? (
              <ul className="divide-y divide-line-muted">
                {due.slice(0, 8).map((x) => (
                  <li key={x.id}><Link to="/growth/follow-ups" className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover">
                    <span className="flex-1 min-w-0"><span className="block text-small font-medium truncate">{x.org_name ?? x.contact_person}</span><span className="block text-caption text-fg-muted truncate">{x.contact_person ?? ''}{x.stage ? ` · ${x.stage}` : ''}</span></span>
                    <span className={`text-caption ${x.next_follow_up! < t ? 'text-danger' : 'text-attention'}`}>{x.next_follow_up! < t ? 'Overdue' : 'Today'}</span>
                  </Link></li>
                ))}
              </ul>
            ) : <p className="px-4 py-8 text-center text-small text-fg-muted">Nobody is waiting for a call back.</p>}
          </Box>
          <RiderGrowth />
          <CompanyTrend />
        </div>
      } />
  );
}
