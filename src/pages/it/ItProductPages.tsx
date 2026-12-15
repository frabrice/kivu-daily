import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, MonitorSmartphone, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import {
  ACTIVE, FEATURE_SIZE, ItData, ItFeature, ItIssue, ItProduct, STAGES, STAGE_OF, Stage, dayLabel, isOpen, keyOf, productStats, useItData, when,
} from '../../lib/it';
import { usePageTitle } from '../../os/workspace';
import { EmptyState, Label } from '../../ui/kit';
import { ChartCard, DailyBars, usePalette } from '../../components/charts/kit';
import Modal from '../../components/Modal';
import IssuePanel from '../../components/it/IssuePanel';
import { IssueFormModal, MilestoneFormModal, StatusLabel } from '../../components/it/ItModals';
import { Band, BandStat, BandStats, GreenBar, K, Pill, StageBars, StageTick, StatusTag, bandMain, bandSecond } from '../../components/it/brand';
import { ProductCard } from '../../components/it/ProductCard';
import { MilestoneCard } from './ItPages';

// IT & Product by product: every product's features, how far each one is,
// the issues moving them forward and the milestones they ship in.

function useCtx() {
  const { profile } = useAuth();
  const data = useItData();
  const me = profile?.id ?? '';
  const member = data.members.find((m) => m.profile_id === me);
  const isLead = profile?.role === 'managing_director' || member?.role === 'head' || member?.role === 'md';
  return { data, me, isLead };
}
const Loading = () => <div className="space-y-3"><div className="h-40 skeleton rounded-[22px]" />{[0, 1].map((i) => <div key={i} className="h-28 skeleton rounded-card" />)}</div>;

// App UIs screens, for links and names.
interface UiScreen { id: string; code: string; title: string; section: string }
interface UiSection { id: string; title: string; subtitle?: string; app?: string; screens: string[] }
function useScreens() {
  const [m, setM] = useState<{ screens: UiScreen[]; sections: UiSection[] } | null>(null);
  useEffect(() => { fetch('/ui-screens/manifest.json').then((r) => r.json()).then(setM).catch(() => setM({ screens: [], sections: [] })); }, []);
  return useMemo(() => ({ byId: new Map((m?.screens ?? []).map((s) => [s.id, s])), sections: m?.sections ?? [] }), [m]);
}
const screenLink = (id: string) => `/product/app-uis?s=${encodeURIComponent(id)}`;

// ================================================================ ALL PRODUCTS
export function ItProducts() {
  usePageTitle('Products');
  const { data } = useCtx();
  const ui = useScreens();
  const stats = useMemo(() => new Map(data.products.map((p) => [p.key, productStats(p, data.features, data.ticks, data.issues)])), [data.products, data.features, data.ticks, data.issues]);
  if (data.loading) return <Loading />;
  const building = data.products.filter((p) => !p.page_only);
  const pages = data.products.filter((p) => p.page_only);
  const all = building.map((p) => stats.get(p.key)!);
  const feats = all.reduce((a, s) => a + s.features, 0);
  const overall = feats ? Math.round(all.reduce((a, s) => a + s.pct * s.features, 0) / feats) : 0;
  const open = data.issues.filter(isOpen).length;
  const active = data.issues.filter((i) => ACTIVE.includes(i.status)).length;
  return (
    <div className="animate-fade-in">
      <Band icon={Package} eyebrow="IT & Product" title="Products"
        subtitle="Everything IT builds, product by product: the features each one needs, how far each feature is, and the issues moving them forward.">
        <BandStats>
          <BandStat label="Across all products" value={`${overall}%`} sub={<GreenBar pct={overall} dark h={5} />} />
          <BandStat label="Features complete" value={`${all.reduce((a, s) => a + s.featuresDone, 0)}/${feats}`} sub="Every stage ticked" />
          <BandStat label="Open issues" value={open} sub={`${active} in progress`} to="/product/issues" />
          <BandStat label="Products" value={building.length} sub={`+ ${pages.length} with designs only`} />
        </BandStats>
      </Band>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mb-6">
        {building.map((p) => <ProductCard key={p.key} p={p} s={stats.get(p.key)!} />)}
      </div>
      <div className="mb-6"><WhoDidIt data={data} keys={building.map((p) => p.key)} /></div>
      <Coverage data={data} ui={ui} />
      {pages.length > 0 && (
        <>
          <h2 className="section-title mb-1">Designs only for now</h2>
          <p className="text-small text-fg-muted mb-3">The screens are in App UIs; no build work is planned yet.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {pages.map((p) => <ProductCard key={p.key} p={p} s={stats.get(p.key)!} />)}
          </div>
        </>
      )}
    </div>
  );
}

/** Every App UIs screen of a product being built belongs to a feature; flow maps for IT do not count. */
function Coverage({ data, ui }: { data: ItData; ui: Ui }) {
  if (!ui.sections.length) return null;
  const inFeature = new Set(data.features.flatMap((f) => f.screens));
  const missing = data.products.filter((p) => !p.page_only).flatMap((p) =>
    ui.sections.filter((x) => p.ui_sections.includes(x.id)).flatMap((x) => x.screens)
      .filter((id) => !inFeature.has(id) && !id.endsWith('Flow'))
      .map((id) => ({ id, p })));
  const unowned = ui.sections.filter((x) => !data.products.some((p) => p.ui_sections.includes(x.id)));
  if (!missing.length && !unowned.length) {
    return <p className="text-small text-fg-muted mb-6 flex items-center gap-2"><span className="w-2 h-2 rounded-full" style={{ background: K.green }} />Every App UIs screen belongs to a feature.</p>;
  }
  return (
    <section className="card p-4 mb-6">
      <h2 className="section-title mb-1">Screens with no feature</h2>
      <p className="text-small text-fg-muted mb-3">New in App UIs and not yet in any feature. Add each to a feature so the work on it is tracked.</p>
      <div className="flex flex-wrap gap-1.5">
        {missing.map(({ id, p }) => { const sc = ui.byId.get(id); return (
          <Link key={p.key + id} to={screenLink(id)} className="text-caption rounded-full bg-inset px-2.5 py-1 hover:text-fg text-fg-muted">
            <span className="font-medium text-fg">{p.name}</span> · <span className="font-mono">{sc?.code}</span> {sc?.title ?? id}
          </Link>
        ); })}
        {unowned.map((x) => <span key={x.id} className="text-caption rounded-full bg-inset px-2.5 py-1 text-fg-muted">No product: {x.title}</span>)}
      </div>
    </section>
  );
}

/** Who did the work: every ticked stage, the features each person built, and the
 *  issues they finished. A tick from an issue counts for whoever had the issue. */
function WhoDidIt({ data, keys }: { data: ItData; keys: string[] }) {
  const rows = useMemo(() => {
    const prods = new Map(data.products.filter((p) => keys.includes(p.key)).map((p) => [p.key, p]));
    const feats = new Map(data.features.filter((f) => prods.has(f.product_key)).map((f) => [f.id, f]));
    const ticks = data.ticks.filter((t) => feats.has(t.feature_id));
    const isComplete = (id: number) => { const f = feats.get(id)!; return prods.get(f.product_key)!.stages.every((st) => ticks.some((t) => t.feature_id === id && t.stage === st)); };
    const by = new Map<string, { id: string; total: number; stages: Partial<Record<Stage, number>>; built: Set<number>; issues: number; products: Set<string> }>();
    const get = (id: string) => { if (!by.has(id)) by.set(id, { id, total: 0, stages: {}, built: new Set(), issues: 0, products: new Set() }); return by.get(id)!; };
    for (const t of ticks) {
      const who = t.done_by ?? (t.issue_id ? data.issues.find((i) => i.id === t.issue_id)?.assignee_id : null);
      if (!who) continue;
      const r = get(who); const f = feats.get(t.feature_id)!;
      r.total++; r.stages[t.stage] = (r.stages[t.stage] ?? 0) + 1; r.products.add(f.product_key);
      if (t.stage === 'build' && isComplete(t.feature_id)) r.built.add(t.feature_id);
    }
    for (const i of data.issues) if (i.status === 'done' && i.assignee_id && i.product_key && prods.has(i.product_key)) { const r = get(i.assignee_id); r.issues++; r.products.add(i.product_key); }
    return [...by.values()].sort((a, b) => b.total - a.total);
  }, [data.products, data.features, data.ticks, data.issues, keys.join()]);
  const many = keys.length > 1;
  return (
    <Card title="Who did it" right={<span className="text-caption text-fg-muted">Stages ticked · features built · issues done</span>}>
      {rows.length ? (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-small font-semibold text-fg truncate">{data.nameOf(r.id)}</span>
                <span className="text-caption text-fg-muted tabular-nums shrink-0"><b className="text-fg">{r.total}</b> stages · <b className="text-fg">{r.built.size}</b> built · <b className="text-fg">{r.issues}</b> issues</span>
              </div>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {STAGES.filter((st) => r.stages[st.key]).map((st) => (
                  <span key={st.key} className="text-micro rounded-full px-2 py-0.5 bg-inset text-fg-muted">{st.label} <b className="text-fg tabular-nums">{r.stages[st.key]}</b></span>
                ))}
              </div>
              {many && <p className="text-caption text-fg-muted mt-1 truncate">{[...r.products].map((k) => data.productName(k)).join(' · ')}</p>}
            </li>
          ))}
        </ul>
      ) : <p className="text-small text-fg-muted">Nothing ticked yet.</p>}
    </Card>
  );
}

// ================================================================ ONE PRODUCT
type Tab = 'overview' | 'features' | 'issues' | 'milestones';
// One menu entry per product: the same page with the key fixed.
const pageCache = new Map<string, () => JSX.Element>();
export function productPage(k: string) {
  if (!pageCache.has(k)) pageCache.set(k, () => <ItProductPage productKey={k} />);
  return pageCache.get(k)!;
}

export function ItProductPage({ productKey }: { productKey?: string } = {}) {
  const route = useParams();
  const key = productKey ?? route.key ?? '';
  const { data, me, isLead } = useCtx();
  const p = data.products.find((x) => x.key === key);
  usePageTitle(p?.name ?? 'Product');
  const [params, setParams] = useSearchParams();
  const tab = (['overview', 'features', 'issues', 'milestones'].includes(params.get('tab') ?? '') ? params.get('tab') : 'overview') as Tab;
  const setTab = (t: Tab | ((x: Tab) => Tab)) => { const v = typeof t === 'function' ? t(tab) : t; setParams(v === 'overview' ? {} : { tab: v }, { replace: true }); };
  const [open, setOpen] = useState<number | null>(null);
  const [newIssue, setNewIssue] = useState<Partial<ItIssue> | null>(null);
  const ui = useScreens();
  const s = useMemo(() => (p ? productStats(p, data.features, data.ticks, data.issues) : null), [p, data.features, data.ticks, data.issues]);
  useEffect(() => { if (p?.page_only) setTab((t) => (t === 'features' ? 'overview' : t)); }, [p?.page_only]);
  if (data.loading) return <Loading />;
  if (!p || !s) return <EmptyState icon={Package} title="No such product" body="Open Products to see them all." action={<Link to="/product/products" className="btn-primary">All products</Link>} />;

  const features = data.features.filter((f) => f.product_key === p.key);
  const issues = data.issues.filter((i) => i.product_key === p.key);
  const milestones = data.milestones.filter((m) => m.product_key === p.key);
  const firstScreen = ui.sections.find((x) => p.ui_sections.includes(x.id))?.screens[0];
  const issue = open ? data.issues.find((i) => i.id === open) : null;
  const tabs: { k: Tab; label: string; n?: number }[] = [
    { k: 'overview', label: 'Overview' },
    ...(!p.page_only || features.length ? [{ k: 'features' as Tab, label: 'Features', n: features.length }] : []),
    { k: 'issues', label: 'Issues', n: issues.filter(isOpen).length },
    { k: 'milestones', label: 'Milestones', n: milestones.length },
  ];

  return (
    <div className="animate-fade-in">
      <Band
        eyebrow={<Link to="/product/products" className="inline-flex items-center gap-1 hover:text-white"><ArrowLeft size={12} /> Products</Link>}
        title={<span className="inline-flex flex-wrap items-center gap-2.5">{p.name} <StatusTag status={p.status} onNavy /></span>}
        subtitle={p.tagline}
        actions={<>
          {firstScreen && <Link to={screenLink(firstScreen)} className={bandSecond}><MonitorSmartphone size={15} /> Screens</Link>}
          <button onClick={() => setNewIssue({ product_key: p.key })} className={bandMain}><Plus size={15} /> New issue</button>
        </>}>
        {p.page_only ? (
          <BandStats>
            <BandStat label="Stage" value="Designs only" sub="No build work planned yet" />
            <BandStat label="Screens designed" value={ui.sections.filter((x) => p.ui_sections.includes(x.id)).reduce((a, x) => a + x.screens.length, 0)} sub="In App UIs" />
            <BandStat label="Open issues" value={s.open} />
            <BandStat label="Milestones" value={milestones.length} />
          </BandStats>
        ) : (
          <BandStats>
            <BandStat label="Complete" value={`${s.pct}%`} sub={<GreenBar pct={s.pct} dark h={5} />} />
            <BandStat label="Features complete" value={`${s.featuresDone}/${s.features}`} sub="Every stage ticked" />
            <BandStat label="Open issues" value={s.open} sub={`${s.active} in progress · ${s.doneIssues} done`} />
            <BandStat label="Expected finish" value={s.finish ? dayLabel(s.finish, true) : s.remaining === 0 ? 'Done' : '—'}
              sub={s.finish ? `${Math.round(s.perWeek * 10) / 10} stages a week` : s.remaining === 0 ? 'Every feature is live' : 'Shows once stages start ticking'} />
          </BandStats>
        )}
      </Band>

      <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4" role="tablist">
        {tabs.map((t) => <Pill key={t.k} on={tab === t.k} onClick={() => setTab(t.k)} count={t.n}>{t.label}</Pill>)}
      </div>

      {tab === 'overview' && <Overview data={data} p={p} s={s} ui={ui} onOpen={setOpen} onTab={setTab} />}
      {tab === 'features' && <Features data={data} p={p} features={features} isLead={isLead} ui={ui} onOpen={setOpen} onNewIssue={(f) => setNewIssue({ product_key: p.key, feature_id: f.id })} />}
      {tab === 'issues' && <Issues data={data} issues={issues} onOpen={setOpen} />}
      {tab === 'milestones' && <Milestones data={data} p={p} milestones={milestones} isLead={isLead} />}

      {newIssue && <IssueFormModal data={data} issue={null} isLead={isLead} me={me} defaults={newIssue} onClose={() => setNewIssue(null)} onSaved={(id) => { data.reload(); setOpen(id); }} />}
      {issue && <IssuePanel data={data} issue={issue} me={me} isLead={isLead} onClose={() => setOpen(null)} />}
    </div>
  );
}

type Ui = ReturnType<typeof useScreens>;
type Stats = NonNullable<ReturnType<typeof productStats>>;

function Card({ title, right, children, pad = true }: { title: string; right?: React.ReactNode; children: React.ReactNode; pad?: boolean }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-2 px-4 pt-3.5 pb-2"><h2 className="section-title flex-1">{title}</h2>{right}</div>
      <div className={pad ? 'px-4 pb-4' : 'pb-1'}>{children}</div>
    </section>
  );
}

function IssueRow({ data, i, onOpen }: { data: ItData; i: ItIssue; onOpen: (id: number) => void }) {
  const f = i.feature_id ? data.features.find((x) => x.id === i.feature_id) : null;
  return (
    <li>
      <button onClick={() => onOpen(i.id)} className="w-full text-left px-4 py-2.5 hover:bg-hover flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-small font-medium truncate"><span className="font-mono text-caption text-fg-muted">{keyOf(i.id)}</span> {i.title}</span>
          <span className="block text-caption text-fg-muted truncate">
            {f ? f.title : 'No feature'}{i.stage ? ` · ${STAGE_OF[i.stage].label}` : ''} · {i.assignee_id ? data.nameOf(i.assignee_id) : 'Nobody yet'}
          </span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0"><Label tone={i.priority === 'p0' ? 'danger' : i.priority === 'p1' ? 'attention' : 'neutral'}>{i.priority.toUpperCase()}</Label><StatusLabel status={i.status} /></span>
      </button>
    </li>
  );
}

function Overview({ data, p, s, ui, onOpen, onTab }: { data: ItData; p: ItProduct; s: Stats; ui: Ui; onOpen: (id: number) => void; onTab: (t: Tab) => void }) {
  const c = usePalette();
  const open = data.issues.filter((i) => i.product_key === p.key && isOpen(i));
  const active = open.filter((i) => ACTIVE.includes(i.status));
  const next = open.filter((i) => !ACTIVE.includes(i.status)).sort((a, b) => a.priority.localeCompare(b.priority) || a.id - b.id).slice(0, 6);
  const sections = ui.sections.filter((x) => p.ui_sections.includes(x.id));
  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      {!p.page_only && (
        <>
          <Card title="Where the features are" right={<button onClick={() => onTab('features')} className="text-caption link">Tick features</button>}>
            <StageBars s={s} />
            <p className="text-caption text-fg-muted mt-3">Each feature moves through {p.stages.map((x) => STAGE_OF[x].label.toLowerCase()).join(', ')}. Bigger features count more.</p>
          </Card>
          <Card title="By part of the product">
            <ul className="space-y-3">
              {s.groups.map((g) => (
                <li key={g.grp}>
                  <div className="flex items-center justify-between text-small mb-1"><span className="font-medium">{g.grp}</span><span className="text-fg-muted tabular-nums">{g.done}/{g.total} · <b className="text-fg">{g.pct}%</b></span></div>
                  <GreenBar pct={g.pct} h={6} />
                </li>
              ))}
            </ul>
          </Card>
          <WhoDidIt data={data} keys={[p.key]} />
          <ChartCard title="Stages ticked per week" subtitle="Last 8 weeks · the starting point on 4 Dec is not counted">
            <DailyBars data={s.weekly.map((w) => ({ day: w.day, ticks: w.ticks }))} series={[{ key: 'ticks', label: 'Stages ticked', color: K.green }]} c={c} height={180} />
          </ChartCard>
        </>
      )}
      <Card title="Being worked on" pad={false} right={<span className="text-caption text-fg-muted">{active.length}</span>}>
        {active.length ? <ul className="divide-y divide-line-muted">{active.map((i) => <IssueRow key={i.id} data={data} i={i} onOpen={onOpen} />)}</ul>
          : <p className="px-4 pb-4 text-small text-fg-muted">Nobody is on {p.name} right now.</p>}
      </Card>
      <Card title="Next up" pad={false} right={<button onClick={() => onTab('issues')} className="text-caption link">All issues</button>}>
        {next.length ? <ul className="divide-y divide-line-muted">{next.map((i) => <IssueRow key={i.id} data={data} i={i} onOpen={onOpen} />)}</ul>
          : <p className="px-4 pb-4 text-small text-fg-muted">No open issues waiting.</p>}
      </Card>
      <Card title="Screens in App UIs" pad={false}>
        {sections.length ? (
          <ul className="divide-y divide-line-muted">
            {sections.map((x) => (
              <li key={x.id}>
                <Link to={screenLink(x.screens[0])} className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover">
                  <span className="w-9 h-9 rounded-[10px] bg-[#EDF3EC] dark:bg-[#1B2D47] flex items-center justify-center shrink-0"><MonitorSmartphone size={16} className="text-[#3E6340] dark:text-[#9DCB99]" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-small font-medium truncate">{x.title}</span><span className="block text-caption text-fg-muted truncate">{x.screens.length} screens{x.subtitle ? ` · ${x.subtitle}` : ''}</span></span>
                  <ChevronRight size={16} className="text-[#C4C8CF]" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="px-4 pb-4 text-small text-fg-muted">No screens designed for {p.name}.</p>}
      </Card>
    </div>
  );
}

function Features({ data, p, features, isLead, ui, onOpen, onNewIssue }: {
  data: ItData; p: ItProduct; features: ItFeature[]; isLead: boolean; ui: Ui; onOpen: (id: number) => void; onNewIssue: (f: ItFeature) => void;
}) {
  const [editing, setEditing] = useState<ItFeature | 'new' | null>(null);
  const [error, setError] = useState('');
  const [show, setShow] = useState<'all' | 'todo' | 'done'>('all');
  const tickOf = (f: ItFeature, st: Stage) => data.ticks.find((t) => t.feature_id === f.id && t.stage === st);
  const complete = (f: ItFeature) => p.stages.every((st) => tickOf(f, st));
  const toggle = async (f: ItFeature, st: Stage) => {
    setError('');
    const t = tickOf(f, st);
    const res = t ? await supabase.from('it_feature_ticks').delete().eq('feature_id', f.id).eq('stage', st) : await supabase.from('it_feature_ticks').insert({ feature_id: f.id, stage: st });
    if (res.error) setError(res.error.message); else data.reload();
  };
  const list = features.filter((f) => (show === 'all' ? true : show === 'done' ? complete(f) : !complete(f)));
  const groups = [...new Set(list.map((f) => f.grp))];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Pill on={show === 'all'} onClick={() => setShow('all')} count={features.length}>All</Pill>
        <Pill on={show === 'todo'} onClick={() => setShow('todo')} count={features.filter((f) => !complete(f)).length}>Still to do</Pill>
        <Pill on={show === 'done'} onClick={() => setShow('done')} count={features.filter(complete).length}>Complete</Pill>
        <span className="flex-1" />
        {!isLead && <span className="text-caption text-fg-muted">The head of IT or Administration ticks stages; they also tick themselves when the issues for a stage are done.</span>}
        {isLead && <button onClick={() => setEditing('new')} className="btn-primary"><Plus size={14} /> Add feature</button>}
      </div>
      {error && <p className="text-small text-danger mb-2">{error}</p>}
      {groups.length ? groups.map((g) => (
        <section key={g} className="card overflow-hidden mb-3">
          <h2 className="section-title px-4 pt-3.5 pb-2">{g}</h2>
          <ul className="divide-y divide-line-muted">
            {list.filter((f) => f.grp === g).map((f) => {
              const fi = data.issues.filter((i) => i.feature_id === f.id && isOpen(i));
              return (
                <li key={f.id} className="px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-body font-semibold">{f.title}</span>
                      <span className="text-micro font-semibold text-fg-muted bg-inset rounded px-1.5 py-px" title="Size: bigger features count more">{FEATURE_SIZE[f.size].label}</span>
                      {complete(f) && <span className="text-micro font-semibold text-[#3E6340] bg-[#EDF3EC] dark:bg-[#1B2D47] dark:text-[#9DCB99] rounded-full px-2 py-px">Complete</span>}
                      {isLead && <button onClick={() => setEditing(f)} className="text-fg-subtle hover:text-fg" aria-label={`Edit ${f.title}`}><Pencil size={13} /></button>}
                    </div>
                    {f.description && <p className="text-small text-fg-muted mt-0.5">{f.description}</p>}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      {f.screens.map((id) => {
                        const sc = ui.byId.get(id);
                        return <Link key={id} to={screenLink(id)} title={sc?.title ?? id} className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-inset text-caption text-fg-muted hover:text-[#3E6340] hover:bg-[#EDF3EC]"><MonitorSmartphone size={11} />{sc?.code ?? id}<span className="hidden sm:inline">{sc ? ` · ${sc.title}` : ''}</span></Link>;
                      })}
                      {fi.map((i) => <button key={i.id} onClick={() => onOpen(i.id)} className="inline-flex items-center h-6 px-2 rounded-full border border-line text-caption hover:border-line-strong"><span className="font-mono text-fg-muted mr-1">{keyOf(i.id)}</span>{i.stage ? STAGE_OF[i.stage].label : 'Issue'}</button>)}
                      <button onClick={() => onNewIssue(f)} className="inline-flex items-center gap-1 h-6 px-2 rounded-full text-caption text-accent-fg hover:bg-[#EDF3EC] dark:hover:bg-[#1B2D47]"><Plus size={11} /> Issue</button>
                    </div>
                  </div>
                  <div className="flex gap-0.5 shrink-0">
                    {p.stages.map((st) => {
                      const t = tickOf(f, st);
                      return <StageTick key={st} stage={st} on={!!t} can={isLead} onToggle={() => toggle(f, st)}
                        who={t ? `${t.issue_id ? `ticked by ${keyOf(t.issue_id)} done` : t.done_by ? data.nameOf(t.done_by) : 'starting point'} · ${when(t.done_at)}` : undefined} />;
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )) : <EmptyState icon={Package} title={show === 'all' ? 'No features yet' : 'Nothing here'} body={show === 'all' && isLead ? 'Add what this product needs to be complete.' : undefined} />}
      {editing && <FeatureModal data={data} p={p} feature={editing === 'new' ? null : editing} ui={ui} onClose={() => setEditing(null)} />}
    </div>
  );
}

function FeatureModal({ data, p, feature, ui, onClose }: { data: ItData; p: ItProduct; feature: ItFeature | null; ui: Ui; onClose: () => void }) {
  const groups = [...new Set(data.features.filter((f) => f.product_key === p.key).map((f) => f.grp))];
  const [f, setF] = useState({ title: feature?.title ?? '', grp: feature?.grp ?? groups[0] ?? 'General', description: feature?.description ?? '', size: feature?.size ?? 'm', screens: feature?.screens ?? [] as string[] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sections = ui.sections.filter((x) => p.ui_sections.includes(x.id));
  const lbl = 'block text-caption font-medium text-fg-muted mb-1';
  const save = async () => {
    if (!f.title.trim()) { setError('Give the feature a name.'); return; }
    setBusy(true); setError('');
    const payload = { title: f.title.trim(), grp: f.grp.trim() || 'General', description: f.description.trim() || null, size: f.size, screens: f.screens };
    const max = Math.max(0, ...data.features.filter((x) => x.product_key === p.key).map((x) => x.sort));
    const slug = `${f.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${Date.now().toString(36)}`;
    const res = feature ? await supabase.from('it_features').update(payload).eq('id', feature.id) : await supabase.from('it_features').insert({ ...payload, product_key: p.key, key: slug, sort: max + 10 });
    setBusy(false);
    if (res.error) { setError(res.error.message); return; }
    data.reload(); onClose();
  };
  const remove = async () => {
    if (!feature || !window.confirm(`Remove "${feature.title}" from ${p.name}? Its ticks go with it; its issues stay, without a feature.`)) return;
    const res = await supabase.from('it_features').delete().eq('id', feature.id);
    if (res.error) { setError(res.error.message); return; }
    data.reload(); onClose();
  };
  return (
    <Modal open onClose={onClose} title={feature ? 'Edit feature' : `New feature · ${p.name}`} subtitle="Something the product needs to be complete." maxWidth="max-w-xl">
      <div className="space-y-3">
        <label className="block"><span className={lbl}>Name *</span><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className="input" autoFocus placeholder="e.g. Book a ride for a guest" /></label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className="block"><span className={lbl}>Part of the product</span><input value={f.grp} onChange={(e) => setF({ ...f, grp: e.target.value })} className="input" list="feature-groups" /><datalist id="feature-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></label>
          <label className="block"><span className={lbl}>Size</span><select value={f.size} onChange={(e) => setF({ ...f, size: e.target.value as ItFeature['size'] })} className="input"><option value="s">S · small</option><option value="m">M · medium</option><option value="l">L · large</option></select></label>
        </div>
        <label className="block"><span className={lbl}>What it does</span><textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={2} className="input resize-none" /></label>
        {sections.length > 0 && (
          <div><span className={lbl}>Its screens in App UIs</span>
            <div className="max-h-52 overflow-y-auto rounded-md border border-line p-2 space-y-2">
              {sections.map((x) => (
                <div key={x.id}>
                  <p className="text-caption font-semibold text-fg-muted mb-1">{x.title}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {x.screens.map((id) => { const on = f.screens.includes(id); const sc = ui.byId.get(id); return (
                      <Pill key={id} on={on} onClick={() => setF({ ...f, screens: on ? f.screens.filter((y) => y !== id) : [...f.screens, id] })}>{sc?.code ?? id} · {sc?.title ?? id}</Pill>
                    ); })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {error && <p className="text-small text-danger">{error}</p>}
        <div className="flex items-center gap-2 pt-1">
          {feature && <button onClick={remove} className="btn-danger"><Trash2 size={14} /> Remove</button>}
          <span className="flex-1" />
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={save} disabled={busy} className="btn-primary">{feature ? 'Save' : 'Add feature'}</button>
        </div>
      </div>
    </Modal>
  );
}

function Issues({ data, issues, onOpen }: { data: ItData; issues: ItIssue[]; onOpen: (id: number) => void }) {
  const [show, setShow] = useState<'open' | 'done' | 'all'>('open');
  const order = ['in_progress', 'in_review', 'testing', 'ready', 'backlog', 'done', 'wont_do'];
  const list = issues.filter((i) => (show === 'open' ? isOpen(i) : show === 'done' ? i.status === 'done' : true))
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.priority.localeCompare(b.priority) || a.id - b.id);
  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mb-3">
        <Pill on={show === 'open'} onClick={() => setShow('open')} count={issues.filter(isOpen).length}>Open</Pill>
        <Pill on={show === 'done'} onClick={() => setShow('done')} count={issues.filter((i) => i.status === 'done').length}>Done</Pill>
        <Pill on={show === 'all'} onClick={() => setShow('all')} count={issues.length}>All, with closed</Pill>
      </div>
      {list.length ? <section className="card overflow-hidden"><ul className="divide-y divide-line-muted">{list.map((i) => <IssueRow key={i.id} data={data} i={i} onOpen={onOpen} />)}</ul></section>
        : <EmptyState icon={Package} title="No issues here" />}
    </div>
  );
}

function Milestones({ data, p, milestones, isLead }: { data: ItData; p: ItProduct; milestones: ReturnType<typeof useItData>['milestones']; isLead: boolean }) {
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  const order = { active: 0, planned: 1, completed: 2, cancelled: 3 } as const;
  const list = [...milestones].sort((a, b) => order[a.status] - order[b.status] || b.start_date.localeCompare(a.start_date));
  return (
    <div>
      {isLead && <div className="flex justify-end mb-3"><button onClick={() => setCreating(true)} className="btn-primary"><Plus size={14} /> New milestone</button></div>}
      {list.length ? <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">{list.map((m) => <MilestoneCard key={m.id} data={data} m={m} />)}</div>
        : <EmptyState icon={Package} title={`No milestones for ${p.name} yet`} body="A milestone is two weeks of work with one goal." />}
      {creating && <MilestoneFormModal data={data} milestone={null} productKey={p.key} onClose={() => setCreating(false)} onSaved={(id) => { data.reload(); nav(`/product/milestones?m=${id}`); }} />}
    </div>
  );
}
