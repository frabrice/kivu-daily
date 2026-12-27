import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock, Flame, Headphones, ListTodo, LucideIcon, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useMyDay, computeStreak } from '../../lib/hooks';
import { formatDateFull, greeting } from '../../lib/utils';
import { Access, useAccess } from '../../os/access';
import { useBadges } from '../../os/badges';
import { MODULES, visiblePages } from '../../os/registry';
import { Ring } from '../../os/shell/Shell';
import { HomeEmbed } from '../../os/homeEmbed';
import { Box, Counter, Label } from '../../ui/kit';
import { today } from '../../lib/performance';
import { TodayMeetingsCard } from '../meetings/TodayMeetingsCard';

// The parts every department home is made of: the hero that tells the
// department's story, "you today", quick actions, the department's live
// overview, and the day's tasks with the person's areas.

export interface Theme { bg: string; accent: string; soft: string }
/** Every home wears the Kivu Ride app's navy band and green (public/ui-screens). */
export const APP_THEME: Theme = { bg: 'linear-gradient(150deg,#14233A 0%,#1B2D47 60%,#22395A 100%)', accent: '#9DCB99', soft: 'rgba(214,224,236,.80)' };
export interface HeroStat { label: string; value: ReactNode; sub?: ReactNode; to?: string }
export interface Action { label: string; hint: string; icon: LucideIcon; to: string }

/** Only actions the person can open. */
export function canOpen(access: Access, path: string) {
  const bare = path.split('?')[0];
  return MODULES.some((m) => visiblePages(m, access).some((p) => p.path === bare));
}

export function Hero({ theme, dept, icon: Icon, mission, story, stats, visual }: {
  theme: Theme; dept: string; icon: LucideIcon; mission: string; story: ReactNode; stats: HeroStat[]; visual: ReactNode;
}) {
  const { profile } = useAuth();
  return (
    <section className="relative overflow-hidden rounded-[26px] text-white mb-4" style={{ background: theme.bg, boxShadow: '0 14px 34px rgba(15,25,45,.28)' }}>
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-2">
        <div className="p-5 sm:p-6 flex flex-col">
          <div className="flex items-center gap-2 text-caption font-semibold uppercase tracking-[.14em]" style={{ color: theme.soft }}>
            <span className="w-7 h-7 rounded-[9px] flex items-center justify-center" style={{ background: 'rgba(255,255,255,.12)' }}><Icon size={15} color={theme.accent} /></span>
            {dept}
          </div>
          <p className="text-caption mt-3" style={{ color: theme.soft }}>{formatDateFull(new Date())} · {greeting()}, {profile?.full_name.trim().split(' ').slice(-1)[0]}</p>
          <h1 className="text-[26px] sm:text-[30px] leading-[1.15] font-semibold mt-1 max-w-xl">{story}</h1>
          <p className="text-body mt-2 max-w-xl" style={{ color: theme.soft }}>{mission}</p>
          <div className="grid grid-cols-3 gap-2 mt-auto pt-5">
            {stats.map((s) => {
              const body = <><div className="text-micro uppercase tracking-wide" style={{ color: theme.soft }}>{s.label}</div><div className="text-h3 font-semibold tabular-nums leading-tight mt-0.5">{s.value}</div>{s.sub && <div className="text-caption mt-0.5 truncate" style={{ color: theme.soft }}>{s.sub}</div>}</>;
              const cls = 'rounded-[14px] px-3 py-2.5 min-w-0 block';
              return s.to ? <Link key={s.label} to={s.to} className={`${cls} hover:brightness-125`} style={{ background: 'rgba(255,255,255,.08)' }}>{body}</Link> : <div key={s.label} className={cls} style={{ background: 'rgba(255,255,255,.08)' }}>{body}</div>;
            })}
          </div>
        </div>
        <div className="relative min-h-[220px] lg:min-h-[300px] px-3 pb-3 lg:p-4">{visual}</div>
      </div>
    </section>
  );
}

/** The person's own day: tasks, streak, cases handed to them. */
export function YouToday() {
  const { profile } = useAuth();
  const access = useAccess();
  const badges = useBadges(access);
  const { tasks, history } = useMyDay(profile?.id);
  const t = today();
  const mine = tasks.filter((x) => x.date === t);
  const open = mine.filter((x) => !x.completed).sort((a, b) => (a.priority === 'high' ? 0 : 1) - (b.priority === 'high' ? 0 : 1) || (a.due_time ?? '99').localeCompare(b.due_time ?? '99'));
  const done = mine.length - open.length;
  const pct = mine.length ? Math.round((done / mine.length) * 100) : 0;
  const first = open[0];
  return (
    <section className="card p-4 flex items-center gap-4">
      <Ring pct={pct} size={64} />
      <div className="flex-1 min-w-0">
        <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle">You today</p>
        <p className="text-body mt-0.5">{first ? <>Start with <b>{first.title.charAt(0).toLowerCase() + first.title.slice(1)}</b>{first.due_time ? <> before <b>{first.due_time.slice(0, 5)}</b></> : null}.</> : mine.length ? 'Everything for today is done.' : 'Nothing on your list today.'}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-caption text-fg-muted">
          <Link to="/me/tasks" className="inline-flex items-center gap-1 hover:text-fg"><ListTodo size={12} /> {done}/{mine.length} tasks</Link>
          <Link to="/me/analytics" className="inline-flex items-center gap-1 hover:text-fg"><Flame size={12} /> {computeStreak(history)}-day streak</Link>
          <Link to="/me/cases" className={`inline-flex items-center gap-1 hover:text-fg ${(badges.myCases ?? 0) ? 'text-attention' : ''}`}><Headphones size={12} /> {badges.myCases ?? 0} cases for you</Link>
        </div>
      </div>
    </section>
  );
}

export function QuickActions({ actions, theme }: { actions: Action[]; theme: Theme }) {
  const access = useAccess();
  const list = actions.filter((a) => canOpen(access, a.to)).slice(0, 6);
  if (!list.length) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {list.map((a) => (
        <Link key={a.label} to={a.to} className="card px-3 py-2.5 flex items-center gap-2.5 hover:border-line-strong group">
          <span className="w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 transition-transform group-hover:scale-110" style={{ background: theme.bg }}><a.icon size={16} color={theme.accent} /></span>
          <span className="min-w-0"><span className="block text-small font-semibold truncate">{a.label}</span><span className="block text-caption text-fg-muted truncate">{a.hint}</span></span>
        </Link>
      ))}
    </div>
  );
}

/** Today's tasks and every page the person can open. */
export function TasksAndAreas() {
  const { profile } = useAuth();
  const access = useAccess();
  const badges = useBadges(access);
  const { tasks } = useMyDay(profile?.id);
  const t = today();
  const mine = tasks.filter((x) => x.date === t);
  const open = mine.filter((x) => !x.completed), done = mine.filter((x) => x.completed);
  const workModules = MODULES.filter((m) => !['home', 'me', 'docs', 'admin'].includes(m.id)).map((m) => ({ m, pages: visiblePages(m, access) })).filter((x) => x.pages.length);
  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <Box title="What needs you today" icon={Sparkles} className="xl:col-span-2" padded={false} right={<Link to="/me/tasks" className="text-caption link">All tasks</Link>}>
        {mine.length === 0 ? <p className="p-6 text-center text-body text-fg-muted">No tasks today.</p> : (
          <ul className="divide-y divide-line-muted">
            {[...open, ...done].map((x) => (
              <li key={x.id}>
                <Link to="/me/tasks" className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover/60">
                  <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${x.completed ? 'bg-success border-success text-white' : 'border-line-strong'}`}>{x.completed && <Check size={10} />}</span>
                  <span className={`flex-1 min-w-0 text-body truncate ${x.completed ? 'line-through text-fg-subtle' : ''}`}>{x.title}</span>
                  {x.smart_key && (x.smart_total ?? 0) > 1 && <span className="hidden sm:flex items-center gap-1 text-caption text-fg-muted"><Zap size={11} className="text-done" />{x.smart_done ?? 0}/{x.smart_total}</span>}
                  {!x.completed && x.priority === 'high' && <Label tone="danger">Urgent</Label>}
                  {x.due_time && !x.completed && <span className="text-caption text-fg-muted flex items-center gap-1"><Clock size={11} />{x.due_time.slice(0, 5)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Box>
      <Box title="Your areas" icon={ArrowRight} padded={false}>
        <div className="divide-y divide-line-muted max-h-[420px] overflow-y-auto">
          {workModules.map(({ m, pages }) => (
            <div key={m.id} className="p-3">
              <p className="px-1 pb-1 text-micro font-semibold uppercase tracking-wide text-fg-subtle flex items-center gap-1.5"><m.icon size={12} /> {m.label}</p>
              {pages.filter((p, i, arr) => arr.findIndex((x) => x.path === p.path) === i && !p.path.includes(':')).map((p) => (
                <Link key={p.id} to={p.path} className="nav-item text-body"><p.icon size={15} /><span className="flex-1">{p.label}</span>{p.badge && (badges[p.badge] ?? 0) > 0 && <Counter n={badges[p.badge]!} tone="danger" />}</Link>
              ))}
            </div>
          ))}
        </div>
      </Box>
    </div>
  );
}

/** One department home: hero, you today and quick actions, the person's own panel, the live overview, the day. */
export function HomeLayout({ hero, actions, theme, mine, overviewTitle, overview }: {
  hero: ReactNode; actions: Action[]; theme: Theme; mine?: ReactNode; overviewTitle: string; overview?: ReactNode;
}) {
  return (
    <div className="animate-fade-in space-y-4">
      {hero}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.3fr] gap-3 items-start">
        <YouToday />
        <QuickActions actions={actions} theme={theme} />
      </div>
      <TodayMeetingsCard />
      {mine}
      {overview && (
        <section>
          <div className="flex items-center gap-3 mb-3 mt-2"><h2 className="text-h3 font-semibold">{overviewTitle}</h2><span className="flex-1 h-px bg-line-muted" /></div>
          <HomeEmbed.Provider value={true}>{overview}</HomeEmbed.Provider>
        </section>
      )}
      <TasksAndAreas />
    </div>
  );
}
