import { useEffect, useMemo, useState } from 'react';
import ExportRowsButton from '../../components/ExportRowsButton';
import HelpButton from '../../components/HelpButton';
import { PhoneIncoming, Plus, PhoneCall, CheckCircle2, Inbox, AlertTriangle, PhoneForwarded, Search, CarTaxiFront, ShieldAlert } from 'lucide-react';
import { useCallTickets, isOverdue, isResponseOverdue, isUnresolved, needsMdAck, sortForWork } from '../../lib/callTickets';
import { todayStr, dateStr } from '../../lib/utils';
import KpiTile from '../../components/KpiTile';
import TicketList from '../../components/callTickets/TicketList';
import TicketDrawer from '../../components/callTickets/TicketDrawer';
import NewCallDrawer from '../../components/callTickets/NewCallDrawer';
import { HandoverBanner, useLatestHandover } from '../../components/callTickets/ShiftHandover';

type Tab = 'callback' | 'open' | 'all';

// The Call Center's inbound desk: log every call, hand off what can't be
// solved on the spot, and close the loop by calling callers back once
// their issue is resolved.
export default function CallTicketsPage({ initialTicketId, initialNew }: { initialTicketId?: string | null; initialNew?: 'call' | 'booking' | null }) {
  const { tickets, people, assignable, loading, reload, personName, updatesFor } = useCallTickets();
  const [tab, setTab] = useState<Tab>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState<false | 'call' | 'booking'>(initialNew ?? false);
  const [toast, setToast] = useState('');
  // One-time welcome for new agents (per browser).
  const [welcome, setWelcome] = useState(() => { try { return !localStorage.getItem('kivu-cc-welcome-seen'); } catch { return false; } });
  const dismissWelcome = () => { setWelcome(false); try { localStorage.setItem('kivu-cc-welcome-seen', '1'); } catch { /* ignore */ } };
  const { handover, reload: reloadHandover } = useLatestHandover();
  const [q, setQ] = useState('');

  useEffect(() => {
    if (initialTicketId && tickets.some((t) => t.id === initialTicketId)) {
      setSelectedId(initialTicketId);
      const t = tickets.find((x) => x.id === initialTicketId)!;
      setTab(t.status === 'resolved' ? 'callback' : isUnresolved(t) ? 'open' : 'all');
    }
  }, [initialTicketId, tickets.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = todayStr();
  const callback = useMemo(() => tickets.filter((t) => t.status === 'resolved').sort((a, b) => (a.resolved_at ?? '').localeCompare(b.resolved_at ?? '')), [tickets]);
  const open = useMemo(() => tickets.filter(isUnresolved).sort(sortForWork), [tickets]);
  const todays = tickets.filter((t) => dateStr(new Date(t.created_at)) === today);
  const solvedToday = todays.filter((t) => t.resolved_on_call).length;
  const overdue = open.filter((t) => isOverdue(t) || isResponseOverdue(t)).length;
  const emergencies = tickets.filter(needsMdAck);
  const all = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tickets.filter((t) => !needle || [t.reference, t.caller_name, t.caller_phone, t.details].some((f) => f.toLowerCase().includes(needle)));
  }, [tickets, q]);

  const selected = tickets.find((t) => t.id === selectedId) ?? null;

  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-20 skeleton rounded-xl" />)}</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2"><PhoneIncoming size={16} className="text-brand-600 dark:text-brand-300" /> Calls & Tickets</h2>
          <p className="text-caption text-fg-subtle mt-0.5">Log every call. Solve it on the spot, or send it to the person in charge.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <HelpButton navKey="call_center_tickets" title="Calls & Tickets" />
          <ExportRowsButton title="Cases" columns={[
            { header: 'Case', key: 'ref' }, { header: 'Opened', key: 'at', width: 18 }, { header: 'Caller', key: 'caller', width: 20 }, { header: 'Phone', key: 'phone', width: 14 },
            { header: 'Caller is', key: 'type' }, { header: 'About', key: 'category', width: 18 }, { header: 'Status', key: 'status' }, { header: 'With', key: 'with', width: 18 },
            { header: 'Solved on the call', key: 'solved' }, { header: 'Trip', key: 'trip' }, { header: 'What happened', key: 'details', width: 50 },
          ]} rows={tickets.map((t) => ({ ref: t.reference, at: new Date(t.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Kigali' }), caller: t.caller_name, phone: t.caller_phone, type: t.caller_type,
            category: t.category.replace(/_/g, ' '), status: t.status.replace(/_/g, ' '), with: t.assignee_id ? personName(t.assignee_id) : '', solved: t.resolved_on_call ? 'Yes' : '', trip: t.trip_reference ?? '', details: t.details }))} />
          <button onClick={() => setCreating('booking')} className="btn-ghost flex items-center gap-1.5 whitespace-nowrap"><CarTaxiFront size={14} /> Log booking</button>
          <button onClick={() => setCreating('call')} className="btn-primary flex items-center gap-1.5 whitespace-nowrap"><Plus size={14} /> New call</button>
        </div>
      </div>

      {welcome && (
        <div className="rounded-xl border border-brand/20 bg-brand/5 p-4 text-small space-y-1.5">
          <p className="font-semibold text-body">Welcome to the Kivu Ride desk</p>
          <p>Every contact goes here: press <b>New call</b>, type the caller's phone number first, then type a word for what it's about — the Script Book card appears beside the form and the right person is pre-selected.</p>
          <p>Solve it on the call, or send it on and give the caller the reference. Emergencies: public help first (112 / 113 / 912 / 111), then set Priority to Emergency.</p>
          <div className="flex gap-2 pt-1">
            <button onClick={dismissWelcome} className="btn-primary text-small">Got it</button>
            <span className="text-caption text-fg-muted self-center">Full guide: <b>How this works</b> (top right) or How to Use.</span>
          </div>
        </div>
      )}

      {handover && <HandoverBanner handover={handover} personName={(id) => personName(id)} onAcknowledged={reloadHandover} />}

      {emergencies.length > 0 && (
        <button onClick={() => setSelectedId(emergencies[0].id)} className="w-full text-left rounded-lg bg-red-700 text-white px-3 py-2 text-small flex items-center gap-2">
          <ShieldAlert size={15} /> {emergencies.length === 1 ? `Emergency ${emergencies[0].reference} is open` : `${emergencies.length} emergencies are open`} — Administration has been alerted. Keep the record updated.
        </button>
      )}

      {toast && (
        <div className="flex items-center gap-2 text-small px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" role="status">
          <CheckCircle2 size={14} /> {toast}
          <button onClick={() => setToast('')} className="ml-auto text-caption underline">Dismiss</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile icon={PhoneCall} label="Calls today" value={String(todays.length)} />
        <KpiTile icon={CheckCircle2} label="Solved on the call today" value={todays.length ? `${solvedToday} (${Math.round((solvedToday / todays.length) * 100)}%)` : '0'} tone="positive" />
        <KpiTile icon={Inbox} label="Open tickets" value={String(open.length)} />
        <KpiTile icon={AlertTriangle} label="Overdue" value={String(overdue)} tone={overdue ? 'negative' : undefined} />
      </div>

      <div className="flex gap-0.5 p-0.5 bg-inset rounded-lg w-fit" role="tablist">
        <TabButton active={tab === 'callback'} onClick={() => setTab('callback')} icon={PhoneForwarded} label="Call back" badge={callback.length} urgent />
        <TabButton active={tab === 'open'} onClick={() => setTab('open')} icon={Inbox} label="Open" badge={open.length} />
        <TabButton active={tab === 'all'} onClick={() => setTab('all')} icon={PhoneCall} label="All calls" />
      </div>

      {tab === 'callback' && (
        <>
          <p className="text-caption text-fg-muted">These are resolved. Call each caller, tell them the outcome, then <b>Close</b> it — or <b>Reopen</b> if it isn't fixed.</p>
          <TicketList tickets={callback} personName={personName} onOpen={(t) => setSelectedId(t.id)} empty="Nobody to call back right now." />
        </>
      )}
      {tab === 'open' && <TicketList tickets={open} personName={personName} onOpen={(t) => setSelectedId(t.id)} empty="No open tickets. Every caller has been taken care of." />}
      {tab === 'all' && (
        <>
          <div className="relative max-w-sm">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={q} onChange={(e) => setQ(e.target.value)} className="input pl-8" placeholder="Search reference, name, phone or details" aria-label="Search calls" />
          </div>
          <TicketList tickets={all} personName={personName} onOpen={(t) => setSelectedId(t.id)} empty={q ? 'No calls match.' : 'No calls logged yet.'} />
        </>
      )}

      {creating && (
        <NewCallDrawer
          people={assignable}
          tickets={tickets}
          initialOutcome={creating === 'booking' ? 'booking' : undefined}
          onClose={() => setCreating(false)}
          onSaved={(ref, to, emergency) => {
            setCreating(false);
            setToast(emergency ? `EMERGENCY ${ref} logged — Administration and the Fleet Manager have been alerted.` : to ? `${ref} sent to ${to}. They've been emailed.` : `${ref} saved and closed.`);
            setTab(to ? 'open' : 'all');
            reload();
          }}
        />
      )}
      {selected && (
        <TicketDrawer ticket={selected} updates={updatesFor(selected.id)} people={people} personName={personName} onClose={() => setSelectedId(null)} onChanged={reload} />
      )}
    </div>
  );
}

function TabButton({ active, onClick, icon: Icon, label, badge, urgent }: { active: boolean; onClick: () => void; icon: typeof Inbox; label: string; badge?: number; urgent?: boolean }) {
  return (
    <button role="tab" aria-selected={active} onClick={onClick} className={`px-3 py-1.5 rounded-md text-small font-medium transition-all flex items-center gap-1.5 ${active ? 'bg-surface-2 text-brand-600 dark:text-brand-300 shadow-sm' : 'text-fg-muted'}`}>
      <Icon size={14} /> {label}
      {(badge ?? 0) > 0 && <span className={`text-micro font-bold text-white px-1.5 py-0.5 rounded-full ${urgent ? 'bg-orange-500' : 'bg-gray-400'}`}>{badge}</span>}
    </button>
  );
}
