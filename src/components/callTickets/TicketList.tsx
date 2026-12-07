import { AlertTriangle, CalendarClock, Inbox } from 'lucide-react';
import { CallTicket } from '../../lib/supabase';
import { Main, Table } from '../../ui/Table';
import { ageLabel, CATEGORY_LABEL, isOverdue, isResponseOverdue, STATUS_META, OUTCOME_LABEL } from '../../lib/callTickets';

// One row per case, on the shared table (cleaner tables, MD Dec 2026): the
// caller and what it's about, who has it, its status and how long the
// caller has been waiting. A red / amber edge marks urgent and late cases.
// The whole case opens in its drawer.
const EDGE = {
  emergency: '[&>td:first-child]:shadow-[inset_3px_0_0_theme(colors.red.700)]',
  urgent: '[&>td:first-child]:shadow-[inset_3px_0_0_theme(colors.red.500)]',
  late: '[&>td:first-child]:shadow-[inset_3px_0_0_theme(colors.amber.400)]',
};

export default function TicketList({
  tickets,
  personName,
  onOpen,
  showAssignee = true,
  empty,
}: {
  tickets: CallTicket[];
  personName: (id: string | null | undefined) => string;
  onOpen: (t: CallTicket) => void;
  showAssignee?: boolean;
  empty: string;
}) {
  const late = (t: CallTicket) => isResponseOverdue(t) || isOverdue(t);
  return (
    <Table
      rows={tickets}
      rowKey={(t) => t.id}
      pageKey="tickets"
      noun="cases"
      empty={{ icon: Inbox, title: empty }}
      onRowClick={onOpen}
      rowClassName={(t) => (t.priority === 'emergency' ? EDGE.emergency : t.priority === 'urgent' ? EDGE.urgent : late(t) ? EDGE.late : '')}
      columns={[
        {
          key: 'caller', header: 'Caller',
          cell: (t) => (
            <Main title={t.caller_name}
              tags={t.priority !== 'normal' ? <span className={`text-micro font-bold px-1.5 py-0.5 rounded text-white ${t.priority === 'emergency' ? 'bg-red-700' : 'bg-red-500'}`}>{t.priority.toUpperCase()}</span> : undefined}
              sub={<>{t.situation ?? CATEGORY_LABEL[t.category]}{t.details ? <span className="text-fg-subtle"> · {t.details}</span> : null}</>} />
          ),
        },
        {
          key: 'who', header: showAssignee ? 'With' : 'Case', hide: 'md',
          cell: (t) => (
            <div className="min-w-0">
              {showAssignee && <p className="truncate">{t.resolved_on_call ? `${t.outcome_kind ? OUTCOME_LABEL[t.outcome_kind] : 'Solved on the call'} · ${personName(t.created_by)}` : personName(t.assignee_id)}</p>}
              <p className={`${showAssignee ? 'text-caption text-fg-muted' : ''} whitespace-nowrap`}><span className="font-mono">{t.reference}</span> · <span className="tabular-nums">{t.caller_phone}</span></p>
            </div>
          ),
        },
        {
          key: 'status', header: 'Status',
          cell: (t) => {
            const noResponse = isResponseOverdue(t);
            const callbackDue = !!t.callback_at && t.status !== 'closed' && new Date(t.callback_at).getTime() <= Date.now();
            const s = STATUS_META[t.status];
            return (
              <div>
                <span className={`label border-transparent ${s.chip}`}>{s.label}</span>
                {late(t) ? <p className="text-caption font-medium text-danger flex items-center gap-1 mt-0.5 whitespace-nowrap"><AlertTriangle size={11} /> {noResponse ? 'No response yet' : 'Overdue'}</p>
                  : callbackDue ? <p className="text-caption font-medium text-attention flex items-center gap-1 mt-0.5 whitespace-nowrap"><CalendarClock size={11} /> Call back now</p> : null}
              </div>
            );
          },
        },
        { key: 'age', header: 'Waiting', align: 'right', cell: (t) => <span className={`text-caption font-medium ${late(t) ? 'text-danger' : 'text-fg-muted'}`}>{ageLabel(t.created_at)}</span> },
      ]}
    />
  );
}
