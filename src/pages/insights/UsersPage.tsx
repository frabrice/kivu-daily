import { FormEvent, ReactNode, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Plus, Repeat, Smartphone, UserCheck, Users2 } from 'lucide-react';
import Modal from '../../components/Modal';
import { ChartCard, DailyBars, RangeTabs, shortDay, usePalette } from '../../components/charts/kit';
import { errorText } from '../../lib/checkIns';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { supabase } from '../../lib/supabase';
import { useDownloads, useUsersList, useUsersStats } from '../../lib/users';
import {
  Channel, CHANNEL_LABEL, CHANNEL_NOTE, CHANNELS, DownloadCount, downloadProblem, finds, Kind, KIND_LABEL, latestDownloads, newPeople, showPhone, Store, STORE_LABEL, UserRow, UsersStats,
} from '../../lib/usersMath';
import { useAccess } from '../../os/access';
import { Box, EmptyState, Label, PageHeader, StatCard, StatGrid, Tone } from '../../ui/kit';
import { Fields, FilterChips, Main, Num, SearchBox, Table, TableBar } from '../../ui/Table';

const date = (iso: string) => kFormat(iso, 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const n = (x: number | undefined) => (x ?? 0).toLocaleString('en-US');
const KIND_TONE: Record<Kind, Tone> = { customer: 'accent', staff: 'neutral', driver: 'info', owner: 'done', test: 'neutral', bad: 'attention' };

/** Everyone who uses Kivu Ride, on every channel. Marketing sees the totals, Administration the people too. */
export default function UsersPage() {
  const { isMd } = useAccess();
  const stats = useUsersStats();
  const s = stats.data;
  return (
    <div className="max-w-6xl animate-fade-in space-y-4">
      <PageHeader icon={Users2} title="Users" subtitle={`Different people who use Kivu Ride, each counted once by phone number.${s?.since ? ` Rides since ${date(s.since)}.` : ''}`} />
      {stats.error ? <Box><EmptyState icon={Users2} title="The numbers did not load" body={errorText(stats.error, 'Check your internet and open the page again.')} /></Box>
        : !s ? <div className="card h-40 animate-pulse" aria-label="Loading" /> : <Numbers s={s} />}
      <Downloads canEdit={isMd} />
      {s && <WhatsApp s={s} />}
      {isMd && <People />}
    </div>
  );
}

function Numbers({ s }: { s: UsersStats }) {
  const out = (['staff', 'driver', 'owner', 'test', 'bad'] as Kind[]).filter((k) => s.left_out[k]);
  const words: Record<Kind, string> = { customer: '', staff: 'staff', driver: 'drivers (now or before)', owner: 'car owners', test: 'test numbers', bad: 'numbers typed wrong' };
  return (
    <>
      <StatGrid>
        <StatCard icon={Users2} label="All customers" value={n(s.all.people)} sub="Each counted once" />
        <StatCard icon={UserCheck} label="Finished a ride" value={n(s.all.finished)} sub={s.all.people ? `${Math.round((s.all.finished / s.all.people) * 100)}% of customers` : undefined} />
        <StatCard icon={Smartphone} label="Active in 30 days" value={n(s.all.d30)} sub={`${n(s.all.d7)} in the last 7 days`} />
        <StatCard icon={Repeat} label="Use more than one channel" value={n(s.all.several)} sub={`Of ${n(s.all.people)} customers`} />
      </StatGrid>
      <Table<Channel> columns={[
        { key: 'ch', header: 'Channel', cell: (c) => <Main title={CHANNEL_LABEL[c]} sub={CHANNEL_NOTE[c]} /> },
        { key: 'people', header: 'Customers', align: 'right', cell: (c) => <Num value={n(s.channels[c]?.people)} /> },
        { key: 'done', header: 'Finished a ride', align: 'right', cell: (c) => <Num value={n(s.channels[c]?.finished)} /> },
        { key: 'd30', header: 'Active 30 days', align: 'right', hide: 'sm', cell: (c) => <Num value={n(s.channels[c]?.d30)} /> },
        { key: 'd7', header: 'Active 7 days', align: 'right', hide: 'sm', cell: (c) => <Num value={n(s.channels[c]?.d7)} /> },
      ]} rows={CHANNELS} rowKey={(c) => c} paged={false} />
      <p className="text-caption text-fg-muted">
        Someone who uses two channels is on both lines, so the lines add up to more than the total.
        {out.length > 0 && ` Not counted as customers: ${out.map((k) => `${n(s.left_out[k])} ${words[k]}`).join(', ')}.`} Phone calls that did not become a booking or a case are not recorded.
      </p>
      <NewPeople s={s} chart="all" title="New customers" />
    </>
  );
}

function NewPeople({ s, chart, title }: { s: UsersStats; chart: 'all' | 'whatsapp_everyone'; title: string }) {
  const c = usePalette();
  const [by, setBy] = useState<'day' | 'week'>(chart === 'all' ? 'week' : 'day');
  const [ch, setCh] = useState<Channel | 'all'>('all');
  const rows = newPeople(s.new, chart === 'all' ? ch : chart, by, kigaliToday(), by === 'week' ? 16 : 30);
  const label = (d: string) => (by === 'week' ? `Week of ${shortDay(d)}` : shortDay(d));
  return (
    <ChartCard title={title} subtitle={`The first time we saw them${chart === 'all' && ch !== 'all' ? ` on: ${CHANNEL_LABEL[ch]}` : ''}, ${by === 'week' ? 'last 16 weeks' : 'last 30 days'}`}
      right={<div className="flex flex-wrap gap-2">
        {chart === 'all' && <select className="input !w-auto" aria-label="Channel" value={ch} onChange={(e) => setCh(e.target.value as Channel | 'all')}><option value="all">All channels</option>{CHANNELS.map((x) => <option key={x} value={x}>{CHANNEL_LABEL[x]}</option>)}</select>}
        <RangeTabs value={by} onChange={setBy} options={[{ v: 'day', label: 'By day' }, { v: 'week', label: 'By week' }]} /></div>}
      table={<table className="w-full text-body"><tbody>{[...rows].reverse().map((r) => <tr key={r.day} className="border-b border-line-muted"><td className="py-1.5">{label(r.day)}</td><td className="py-1.5 text-right tabular-nums">{r.n}</td></tr>)}</tbody></table>}>
      <DailyBars data={rows} series={[{ key: 'n', label: 'New people', color: c.blue }]} c={c} height={200} tipTitle={label} />
    </ChartCard>
  );
}

// ---------------------------------------------------------------- downloads
function Downloads({ canEdit }: { canEdit: boolean }) {
  const q = useDownloads();
  const [open, setOpen] = useState(false);
  const rows = q.data ?? [];
  const card = (store: Store): ReactNode => {
    const d = latestDownloads(rows, store);
    return <StatCard icon={Smartphone} label={STORE_LABEL[store]} value={d ? n(d.total) : '–'}
      sub={q.error ? 'Did not load' : !d ? 'No number yet' : `On ${shortDay(d.day)}${d.grew !== null ? `, ${d.grew < 0 ? '' : '+'}${n(d.grew)} since ${shortDay(d.since!)}` : ''}`} />;
  };
  return (
    <Box title="App downloads" icon={Smartphone} right={canEdit && <button type="button" className="btn-ghost text-caption flex items-center gap-1" onClick={() => setOpen(true)}><Plus size={13} /> Add a number</button>}>
      <div className="grid sm:grid-cols-2 gap-3">{card('ios')}{card('android')}</div>
      <p className="text-caption text-fg-muted mt-3">All downloads since the start, copied from App Store Connect and Google Play Console. Someone who downloads the app and never books is only in this number.</p>
      {rows.length > 0 && <details className="mt-2"><summary className="link cursor-pointer text-body">See every number</summary><History rows={rows} canEdit={canEdit} /></details>}
      {open && <AddDownloads rows={rows} onClose={() => setOpen(false)} />}
    </Box>
  );
}

function History({ rows, canEdit }: { rows: DownloadCount[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const remove = async (r: DownloadCount) => {
    if (!window.confirm(`Delete ${n(r.total)} for ${STORE_LABEL[r.store]} on ${shortDay(r.day)}?`)) return;
    const { error: e } = await supabase.from('app_download_counts').delete().eq('store', r.store).eq('day', r.day);
    setError(e ? errorText(e, 'It was not deleted.') : ''); await qc.invalidateQueries({ queryKey: ['app-downloads'] });
  };
  return (
    <div className="mt-2">
      <Table<DownloadCount> columns={[
        { key: 'day', header: 'Day', cell: (r) => <Main title={date(`${r.day}T12:00:00Z`)} sub={r.note} /> },
        { key: 'store', header: 'Store', cell: (r) => STORE_LABEL[r.store] },
        { key: 'total', header: 'Downloads', align: 'right', cell: (r) => <Num value={n(r.total)} /> },
      ]} rows={[...rows].reverse()} rowKey={(r) => r.store + r.day} actions={canEdit ? (r) => <button type="button" className="btn-ghost text-caption" onClick={() => void remove(r)}>Delete</button> : undefined} pageKey="app-downloads" noun="numbers" />
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </div>
  );
}

function AddDownloads({ rows, onClose }: { rows: DownloadCount[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [store, setStore] = useState<Store>('ios');
  const [total, setTotal] = useState('');
  const [day, setDay] = useState(kigaliToday());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const wrong = downloadProblem(total, day, store, rows, kigaliToday());
    if (wrong) { setError(wrong); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.from('app_download_counts').upsert({ store, day, total: Number(total) }, { onConflict: 'store,day' });
    setBusy(false);
    if (err) { setError(errorText(err, 'It was not saved. Try again.')); return; }
    await qc.invalidateQueries({ queryKey: ['app-downloads'] }); onClose();
  };
  return (
    <Modal open onClose={onClose} title="Add a downloads number" subtitle="All downloads since the start, as the store shows it">
      <form className="space-y-4" onSubmit={(e) => void save(e)}>
        <label className="block"><span className="text-body font-medium">Store</span><select className="input mt-1" value={store} onChange={(e) => { setStore(e.target.value as Store); setError(''); }}><option value="ios">{STORE_LABEL.ios}</option><option value="android">{STORE_LABEL.android}</option></select></label>
        <label className="block"><span className="text-body font-medium">Downloads since the start</span><input className="input mt-1 tabular-nums" inputMode="numeric" value={total} onChange={(e) => { setTotal(e.target.value.replace(/[\s,]/g, '')); setError(''); }} aria-describedby="downloads-error" autoFocus /></label>
        <label className="block"><span className="text-body font-medium">The day the store showed it</span><input className="input mt-1" type="date" max={kigaliToday()} value={day} onChange={(e) => { setDay(e.target.value); setError(''); }} /></label>
        <p id="downloads-error" aria-live="polite" className="text-danger">{error}</p>
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving' : 'Save'}</button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Mr. Kivu
function WhatsApp({ s }: { s: UsersStats }) {
  const w = s.whatsapp;
  const kinds = (['customer', 'driver', 'owner', 'staff', 'test'] as Kind[]).filter((k) => w.kinds[k]);
  return (
    <section className="space-y-3">
      <h2 className="text-ui font-semibold flex items-center gap-2 pt-2"><MessageCircle size={16} className="text-fg-muted" /> Mr. Kivu on WhatsApp</h2>
      <StatGrid>
        <StatCard label="People who wrote to him" value={n(w.people)} sub={kinds.map((k) => `${KIND_LABEL[k]}: ${n(w.kinds[k])}`).join(', ')} />
        <StatCard label="Active in 30 days" value={n(w.d30)} sub={`${n(w.d7)} in the last 7 days`} />
        <StatCard label="Booked a real ride" value={n(w.booked)} sub="Practice rides left out" />
        <StatCard label="Finished a ride" value={n(w.finished)} sub="Booked with him" />
      </StatGrid>
      <NewPeople s={s} chart="whatsapp_everyone" title="New people who wrote to him (staff too)" />
    </section>
  );
}

// ---------------------------------------------------------------- the people
function People() {
  const q = useUsersList(true);
  const [ch, setCh] = useState<Channel | 'all'>('whatsapp');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [find, setFind] = useState('');
  const inChannel = useMemo(() => (q.data ?? []).filter((r) => ch === 'all' || r.channels.includes(ch)), [q.data, ch]);
  const rows = inChannel.filter((r) => (kind === 'all' || r.kind === kind) && finds(r, find));
  const count = (k: Kind) => inChannel.filter((r) => r.kind === k).length;
  const wa = ch === 'whatsapp';
  const first = (r: UserRow) => (wa ? r.wa_first! : r.first_at), last = (r: UserRow) => (wa ? r.wa_last! : r.last_at);
  return (
    <section className="space-y-3">
      <h2 className="text-ui font-semibold flex items-center gap-2 pt-2"><Users2 size={16} className="text-fg-muted" /> The people and their numbers <Label>Administration only</Label></h2>
      {q.error ? <p role="alert" className="text-danger">{errorText(q.error, 'The list did not load.')}</p> : (
        <Table<UserRow> loading={q.isLoading} rows={rows} rowKey={(r) => r.k} pageKey="users" noun="people" resetKey={`${ch}${kind}${find}`} empty="Nobody here."
          toolbar={<TableBar
            chips={<FilterChips<Kind | 'all'> value={kind} onChange={setKind} items={[{ key: 'all', label: 'All', n: inChannel.length }, ...(['customer', 'driver', 'owner', 'staff', 'test', 'bad'] as Kind[]).filter((k) => count(k) || k === kind).map((k) => ({ key: k, label: KIND_LABEL[k], n: count(k) }))]} />}
            search={<SearchBox value={find} onChange={setFind} placeholder="Name or phone" />}
            right={<select className="input !w-auto" aria-label="Channel" value={ch} onChange={(e) => { setCh(e.target.value as Channel | 'all'); setKind('all'); }}>{[...CHANNELS].reverse().map((x) => <option key={x} value={x}>{CHANNEL_LABEL[x]}</option>)}<option value="all">All channels</option></select>} />}
          columns={[
            { key: 'who', header: 'Name', cell: (r) => <Main title={r.name ?? 'No name'} sub={showPhone(r)} /> },
            { key: 'kind', header: 'Type', cell: (r) => <Label tone={KIND_TONE[r.kind]}>{KIND_LABEL[r.kind]}</Label> },
            { key: 'last', header: 'Last seen', hide: 'sm', cell: (r) => date(last(r)) },
            ...(wa ? [{ key: 'q', header: 'Questions', align: 'right' as const, hide: 'sm' as const, cell: (r: UserRow) => <Num value={n(r.questions)} /> }] : []),
            { key: 'rides', header: wa ? 'Rides with him' : 'Finished rides', align: 'right', cell: (r) => <Num value={n(wa ? r.wa_rides : r.rides)} sub={wa && r.wa_booked > r.wa_rides ? `${n(r.wa_booked)} booked` : undefined} /> },
          ]}
          expand={(r) => <Fields items={[
            { label: 'Phone', value: showPhone(r) }, { label: 'First seen', value: date(first(r)) }, { label: 'Last seen', value: date(last(r)) },
            { label: 'Channels', value: r.channels.map((x) => CHANNEL_LABEL[x]).join(', ') }, { label: 'All finished rides', value: n(r.rides) }, { label: 'Questions to Mr. Kivu', value: r.questions ? n(r.questions) : null },
          ]} />} />
      )}
    </section>
  );
}
