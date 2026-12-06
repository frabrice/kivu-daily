import { Fragment, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleDashed, Lock, Unlock, Plus, Truck, UserRound, Users2 } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { shiftDay } from '../../lib/fleet';
import { todayStr } from '../../lib/utils';
import {
  CloseArea, DEPT_CHECKLISTS, DriverWeekRow, driverWeekRows, OwnerWeekRow, ownerWeekRows, reopenWeek, useDriverWeek, useOwnerWeek,
  useSaveWeekClose, useWeekCloses, WeekClose, weekEndOf, weekLabel, weekStartOf, weekToClose,
} from '../../lib/weekClose';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid, UnderlineTabs } from '../../ui/kit';
import LogDepositDrawer from '../../components/fleet/LogDepositDrawer';

// The Saturday close (MD, 6 Dec 2026): every Saturday the week (Sunday to
// Saturday) is checked and closed. Drivers: did everyone pay? Owners: is
// every payout paid and recorded? Departments: each one's own checklist.
// A closed week is locked until the MD reopens it.

type Tab = 'drivers' | 'owners' | 'departments';

export default function WeekClosePage() {
  const access = useAccess();
  const [params, setParams] = useSearchParams();
  const week = weekStartOf(params.get('week') ?? weekToClose());
  const setWeek = (w: string) => { const n = new URLSearchParams(params); n.set('week', w); setParams(n, { replace: true }); };
  const { data: closes = [] } = useWeekCloses(week);
  const closeOf = (area: CloseArea) => closes.find((c) => c.area === area) ?? null;

  const seesDrivers = access.isMd || access.in('fleet', 'finance');
  const seesOwners = access.isMd || access.dept === 'finance';
  const tabs = [
    ...(seesDrivers ? [{ key: 'drivers' as Tab, label: 'Drivers', icon: Truck }] : []),
    ...(seesOwners ? [{ key: 'owners' as Tab, label: 'Owners', icon: UserRound }] : []),
    { key: 'departments' as Tab, label: access.isMd ? 'Departments' : 'My department', icon: Users2 },
  ];
  const tab = (tabs.find((t) => t.key === params.get('tab'))?.key ?? tabs[0].key) as Tab;
  const setTab = (t: Tab) => { const n = new URLSearchParams(params); n.set('tab', t); setParams(n, { replace: true }); };
  const thisWeek = weekStartOf(todayStr());

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={CalendarCheck} title="Saturday close"
        subtitle="Every Saturday we check the week and close it: every driver paid, every owner paid and recorded, every department's list done. A closed week is locked."
        actions={
          <div className="flex items-center gap-1">
            <button className="btn-ghost px-2" aria-label="Week before" onClick={() => setWeek(shiftDay(week, -7))}><ChevronLeft size={16} /></button>
            <span className="text-ui font-semibold tabular-nums px-1">{weekLabel(week)}</span>
            <button className="btn-ghost px-2" aria-label="Week after" disabled={week >= thisWeek} onClick={() => setWeek(shiftDay(week, 7))}><ChevronRight size={16} /></button>
            {week !== weekToClose() && <button className="btn-ghost text-caption" onClick={() => setWeek(weekToClose())}>Week to close</button>}
          </div>
        } />

      <UnderlineTabs tabs={tabs.map((t) => ({ ...t, label: `${t.label}${closeOf(t.key === 'departments' ? (access.dept ?? '') : t.key)?.status === 'closed' && t.key !== 'departments' ? ' ✓' : ''}` }))} value={tab} onChange={setTab} />

      {tab === 'drivers' && <DriversTab week={week} close={closeOf('drivers')} />}
      {tab === 'owners' && <OwnersTab week={week} close={closeOf('owners')} />}
      {tab === 'departments' && <DepartmentsTab week={week} closes={closes} />}
    </div>
  );
}

// ------------------------------------------------------------ shared

function CloseBar({ area, week, close, summary, needsNote, ready, readyText }: {
  area: CloseArea; week: string; close: WeekClose | null; summary: Record<string, unknown>;
  needsNote: boolean; ready: boolean; readyText: string;
}) {
  const access = useAccess();
  const { profile } = useAuth();
  const qc = useQueryClient();
  const save = useSaveWeekClose(week);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canClose = access.isMd || (area === 'drivers' ? access.in('fleet', 'finance') : area === 'owners' ? access.dept === 'finance' : access.dept === area);
  const saturday = weekEndOf(week);
  const early = todayStr() < saturday;

  if (close?.status === 'closed') {
    const by = (close.summary as { by_name?: string } | null)?.by_name;
    return (
      <div className="rounded-card border border-success/40 bg-success/5 px-4 py-3 flex flex-wrap items-center gap-3">
        <Lock size={16} className="text-success" />
        <p className="flex-1 text-body">
          <b>Closed</b>{by ? ` by ${by}` : ''}{close.closed_at ? ` on ${new Date(close.closed_at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}.
          {close.note && <span className="text-fg-muted"> “{close.note}”</span>}
        </p>
        {access.isMd && (
          <button className="btn-secondary" onClick={async () => {
            const reason = window.prompt('Why reopen this week? (saved with it)');
            if (!reason) return;
            try { await reopenWeek(area, week, reason); } catch (e) { window.alert((e as Error).message); }
            qc.invalidateQueries({ queryKey: ['week-closes', week] });
          }}><Unlock size={14} /> Reopen</button>
        )}
      </div>
    );
  }
  if (!canClose) return null;
  return (
    <div className="card p-4 space-y-3">
      {close?.reopened_at && <p className="text-caption text-attention">Reopened{close.reopen_reason ? `: “${close.reopen_reason}”` : ''}</p>}
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[240px]">
          <p className="text-body font-semibold flex items-center gap-1.5">{ready ? <CheckCircle2 size={15} className="text-success" /> : <CircleDashed size={15} className="text-attention" />} {readyText}</p>
          <textarea className="input mt-2 min-h-[60px]" placeholder={needsNote ? 'What happens with what is still missing? (needed to close)' : 'A note for the week (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <p className="text-caption text-danger mt-1">{error}</p>}
        </div>
        <button className="btn-primary self-end" disabled={busy || early || (needsNote && !note.trim())}
          title={early ? `The week can be closed from Saturday ${saturday}` : undefined}
          onClick={async () => {
            setBusy(true); setError('');
            try { await save(area, { checks: close?.checks ?? {}, note: note.trim() || null, summary: { ...summary, by_name: profile?.full_name ?? null }, close: true }); }
            catch (e) { setError((e as Error).message); }
            setBusy(false);
          }}>
          <Lock size={14} /> {early ? `Closes from Saturday` : 'Close the week'}
        </button>
      </div>
    </div>
  );
}

function Chips<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; n?: number }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {items.map((i) => (
        <button key={i.key} onClick={() => onChange(i.key)}
          className={`px-3 h-8 rounded-[10px] text-sm font-medium ${value === i.key ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`}>
          {i.label}{i.n !== undefined && <span className={`ml-1.5 tabular-nums ${value === i.key ? 'text-white/70' : 'text-fg-subtle'}`}>{i.n}</span>}
        </button>
      ))}
    </div>
  );
}

function Balance({ n }: { n: number }) {
  if (n < 0) return <Label tone="danger">Owes {rwf(-n)}</Label>;
  if (n === 0) return <Label tone="success">Paid up</Label>;
  return <Label tone="success">Ahead {rwf(n)}</Label>;
}

// ------------------------------------------------------------ drivers

function DriversTab({ week, close }: { week: string; close: WeekClose | null }) {
  const { data, isLoading, refetch } = useDriverWeek(week);
  const [filter, setFilter] = useState<'all' | 'owe' | 'ok' | 'unconfirmed'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [logging, setLogging] = useState<DriverWeekRow | null>(null);
  const rows = useMemo(() => (data ? driverWeekRows(data, week) : []), [data, week]);
  const owe = rows.filter((r) => r.balance < 0);
  const unconfirmed = rows.filter((r) => r.unconfirmed > 0);
  const shown = filter === 'owe' ? owe : filter === 'ok' ? rows.filter((r) => r.balance >= 0) : filter === 'unconfirmed' ? unconfirmed : rows;
  const due = rows.reduce((s, r) => s + r.due, 0);
  const paid = rows.reduce((s, r) => s + r.paid, 0);
  const short = owe.reduce((s, r) => s - r.balance, 0);
  const locked = close?.status === 'closed';

  if (isLoading) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  return (
    <div className="space-y-4">
      <StatGrid cols={4}>
        <StatCard label="Due this week" value={rwf(due)} sub={`${rows.length} drivers`} />
        <StatCard label="Collected" value={rwf(paid)} sub={unconfirmed.length ? `${unconfirmed.length} not confirmed yet` : 'All confirmed'} tone={paid >= due ? 'success' : undefined} />
        <StatCard label="Still owed" value={rwf(short)} tone={short > 0 ? 'danger' : 'success'} sub={short > 0 ? 'At the end of the week' : 'Nobody owes'} />
        <StatCard label="Drivers who owe" value={`${owe.length} / ${rows.length}`} tone={owe.length ? 'danger' : 'success'} />
      </StatGrid>

      <Box padded={false} title="Every driver this week" right={
        <Chips value={filter} onChange={setFilter} items={[
          { key: 'all', label: 'All', n: rows.length }, { key: 'owe', label: 'Owe', n: owe.length },
          { key: 'ok', label: 'Paid up', n: rows.length - owe.length }, { key: 'unconfirmed', label: 'Not confirmed', n: unconfirmed.length },
        ]} />
      }>
        {shown.length === 0 ? <EmptyState title={filter === 'owe' ? 'Nobody owes. ' : 'No drivers here'} /> : (
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                <th className="px-4 py-2 font-semibold">Driver</th>
                <th className="px-2 py-2 font-semibold text-right hidden sm:table-cell">Due</th>
                <th className="px-2 py-2 font-semibold text-right">Paid</th>
                <th className="px-4 py-2 font-semibold text-right">End of week</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = open === r.driver.id;
                return (
                  <Fragment key={r.driver.id}>
                    <tr onClick={() => setOpen(isOpen ? null : r.driver.id)} className={`border-b border-line cursor-pointer ${isOpen ? 'bg-hover/50' : 'hover:bg-hover/40'}`}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <ChevronDown size={14} className={`text-fg-subtle transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                          <div className="min-w-0">
                            <p className="font-medium truncate">{r.driver.full_name}</p>
                            <p className="text-caption text-fg-muted">{r.car ?? 'No car'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-fg-muted hidden sm:table-cell">{rwf(r.due)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{rwf(r.paid)}{r.unconfirmed > 0 && <span className="block text-caption text-attention">{rwf(r.unconfirmed)} not confirmed</span>}</td>
                      <td className="px-4 py-2.5 text-right"><Balance n={r.balance} /></td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-line bg-inset/40">
                        <td colSpan={4} className="px-4 py-3">
                          <div className="flex flex-wrap items-start gap-4">
                            <div className="flex-1 min-w-[240px]">
                              <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1.5">Payments this week</p>
                              {r.payments.length === 0 ? <p className="text-caption text-fg-muted">None recorded.</p> : (
                                <ul className="space-y-1">
                                  {r.payments.sort((a, b) => a.paid_date.localeCompare(b.paid_date)).map((p) => (
                                    <li key={p.id} className="flex items-center gap-3 text-caption">
                                      <span className="w-24 text-fg-muted">{new Date(`${p.paid_date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
                                      <span className="tabular-nums font-medium">{rwf(Number(p.amount))}</span>
                                      <span className="text-fg-subtle">{p.payment_method === 'bank' ? p.bank_name ?? 'Bank' : 'MoMo'}</span>
                                      {p.status !== 'confirmed' && <Label tone="attention">Not confirmed</Label>}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <Link className="btn-ghost" to={`/fleet/drivers/${r.driver.id}`}>Open driver</Link>
                              {!locked && <button className="btn-primary" onClick={() => setLogging(r)}><Plus size={14} /> Record a payment</button>}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Box>

      <CloseBar area="drivers" week={week} close={close} needsNote={owe.length > 0 || unconfirmed.length > 0}
        ready={owe.length === 0 && unconfirmed.length === 0}
        readyText={owe.length ? `${owe.length} ${owe.length === 1 ? 'driver owes' : 'drivers owe'} ${rwf(short)}` : unconfirmed.length ? `${unconfirmed.length} payments wait for the MD to confirm` : 'Every driver paid and every payment is confirmed'}
        summary={{ due, paid, short, drivers: rows.length, owe: owe.map((r) => ({ id: r.driver.id, name: r.driver.full_name, owes: -r.balance })) }} />

      {logging && data && (
        <LogDepositDrawer driver={logging.driver} deposits={data.deposits} onClose={() => setLogging(null)} onSaved={() => { setLogging(null); refetch(); }} />
      )}
    </div>
  );
}

// ------------------------------------------------------------ owners

function OwnersTab({ week, close }: { week: string; close: WeekClose | null }) {
  const { data, isLoading } = useOwnerWeek();
  const [filter, setFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const rows = useMemo(() => (data ? ownerWeekRows(data, week) : []), [data, week]);
  const owing = (r: OwnerWeekRow) => r.unpaid + r.older > 0;
  const shown = filter === 'unpaid' ? rows.filter(owing) : filter === 'paid' ? rows.filter((r) => !owing(r)) : rows;
  const due = rows.reduce((s, r) => s + r.due, 0);
  const paid = rows.reduce((s, r) => s + r.paid, 0);
  const unpaid = rows.reduce((s, r) => s + r.unpaid, 0);
  const older = rows.reduce((s, r) => s + r.older, 0);

  if (isLoading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  return (
    <div className="space-y-4">
      <StatGrid cols={4}>
        <StatCard label="Owners' payouts this week" value={rwf(due)} />
        <StatCard label="Paid" value={rwf(paid)} tone={paid >= due && due > 0 ? 'success' : undefined} />
        <StatCard label="Not paid this week" value={rwf(unpaid)} tone={unpaid ? 'danger' : 'success'} />
        <StatCard label="Not paid from before" value={rwf(older)} tone={older ? 'danger' : 'success'} sub={older ? 'Weeks before this one' : 'Nothing left from before'} />
      </StatGrid>

      <Box padded={false} title="Every owner" right={
        <Chips value={filter} onChange={setFilter} items={[
          { key: 'all', label: 'All', n: rows.length }, { key: 'unpaid', label: 'Not paid', n: rows.filter(owing).length }, { key: 'paid', label: 'All paid', n: rows.filter((r) => !owing(r)).length },
        ]} />
      }>
        {shown.length === 0 ? <EmptyState title="No owners here" /> : (
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                <th className="px-4 py-2 font-semibold">Owner</th>
                <th className="px-2 py-2 font-semibold text-right hidden sm:table-cell">This week</th>
                <th className="px-2 py-2 font-semibold text-right">Paid</th>
                <th className="px-4 py-2 font-semibold text-right">Still to pay</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.owner.id} className="border-b border-line last:border-0 hover:bg-hover/40">
                  <td className="px-4 py-2.5">
                    <Link to={`/finance/owners/${r.owner.id}`} className="font-medium hover:underline">{r.owner.full_name}</Link>
                    <p className="text-caption text-fg-muted truncate">{r.cars.length ? r.cars.join(' · ') : 'No car now'}</p>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-fg-muted hidden sm:table-cell">{rwf(r.due)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{rwf(r.paid)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {owing(r) ? (
                      <>
                        <Label tone="danger">{rwf(r.unpaid + r.older)}</Label>
                        {r.older > 0 && <p className="text-caption text-fg-muted mt-0.5">{rwf(r.older)} since {r.oldest}</p>}
                      </>
                    ) : <Label tone="success">All paid</Label>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Box>
      <p className="text-caption text-fg-muted">Pay an owner, or mark a payout paid, from <Link className="link" to="/finance/owners">Finance → Owners</Link>. Payouts come from each car’s weekly amount; payments made by hand count too.</p>

      <CloseBar area="owners" week={week} close={close} needsNote={unpaid + older > 0} ready={unpaid + older === 0}
        readyText={unpaid + older > 0 ? `${rwf(unpaid + older)} still to pay owners` : 'Every owner is paid and recorded'}
        summary={{ due, paid, unpaid, older, owners: rows.filter(owing).map((r) => ({ id: r.owner.id, name: r.owner.full_name, owed: r.unpaid + r.older })) }} />
    </div>
  );
}

// ------------------------------------------------------------ departments

function DepartmentsTab({ week, closes }: { week: string; closes: WeekClose[] }) {
  const access = useAccess();
  const depts = Object.entries(DEPT_CHECKLISTS).filter(([slug]) => access.isMd || access.dept === slug);
  if (depts.length === 0) return <EmptyState icon={Users2} title="No weekly list for your department yet" body="Ask the MD what your department checks every Saturday." />;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {depts.map(([slug, d]) => <DeptCard key={slug} slug={slug} label={d.label} items={d.items} week={week} close={closes.find((c) => c.area === slug) ?? null} />)}
    </div>
  );
}

function DeptCard({ slug, label, items, week, close }: { slug: string; label: string; items: { key: string; label: string }[]; week: string; close: WeekClose | null }) {
  const access = useAccess();
  const { profile } = useAuth();
  const save = useSaveWeekClose(week);
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const checks = close?.checks ?? {};
  const done = items.filter((i) => checks[i.key]).length;
  const closed = close?.status === 'closed';
  const can = access.isMd || access.dept === slug;
  const early = todayStr() < weekEndOf(week);

  const tick = async (key: string) => {
    if (!can || closed) return;
    const next = { ...checks };
    if (next[key]) delete next[key]; else next[key] = { by: profile?.id ?? null, by_name: profile?.full_name ?? null, at: new Date().toISOString() };
    setError('');
    try { await save(slug, { checks: next, note: close?.note ?? null }); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className={`card p-0 overflow-hidden ${closed ? 'border-success/40' : ''}`}>
      <div className="flex items-center gap-2 px-4 py-3 border-b border-line">
        <p className="flex-1 font-semibold">{label}</p>
        {closed ? <Label tone="success" icon={Lock}>Closed</Label> : <span className="text-caption text-fg-muted tabular-nums">{done}/{items.length}</span>}
      </div>
      <ul className="p-2">
        {items.map((i) => {
          const c = checks[i.key];
          return (
            <li key={i.key}>
              <button disabled={!can || closed} onClick={() => tick(i.key)} className="w-full flex items-start gap-3 rounded-lg px-2 py-2 text-left enabled:hover:bg-hover disabled:cursor-default">
                {c ? <CheckCircle2 size={18} className="text-success shrink-0 mt-px" /> : <CircleDashed size={18} className="text-fg-subtle shrink-0 mt-px" />}
                <span className="flex-1">
                  <span className={`block text-body ${c ? 'text-fg' : 'text-fg-muted'}`}>{i.label}</span>
                  {c && <span className="block text-caption text-fg-subtle">{c.by_name ?? 'Someone'} · {new Date(c.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className="px-4 pb-2 text-caption text-danger">{error}</p>}
      {can && (
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-line bg-inset/40">
          {closed ? (
            access.isMd && <button className="btn-secondary" onClick={async () => {
              const reason = window.prompt('Why reopen this week? (saved with it)');
              if (!reason) return;
              try { await reopenWeek(slug, week, reason); } catch (e) { window.alert((e as Error).message); }
              qc.invalidateQueries({ queryKey: ['week-closes', week] });
            }}><Unlock size={14} /> Reopen</button>
          ) : (
            <button className="btn-primary" disabled={done < items.length || early}
              title={early ? 'The week can be closed from its Saturday' : done < items.length ? 'Tick every line first' : undefined}
              onClick={async () => {
                setError('');
                try { await save(slug, { checks, note: close?.note ?? null, summary: { done, total: items.length, by_name: profile?.full_name ?? null }, close: true }); }
                catch (e) { setError((e as Error).message); }
              }}><Lock size={14} /> Close {label}’s week</button>
          )}
        </div>
      )}
    </div>
  );
}
