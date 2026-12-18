import { useMemo, useState } from 'react';
import HelpButton from '../../components/HelpButton';
import { Phone, PhoneCall } from 'lucide-react';
import { useCallCenterData, STAGE_LABEL } from '../../lib/callCenter';
import LogCallDrawer from '../../components/callCenter/LogCallDrawer';
import { Driver } from '../../lib/supabase';

interface CallQueuePageProps { data?: ReturnType<typeof useCallCenterData> }

// See FleetPipelinePage.tsx for why this takes an optional pre-fetched
// data prop rather than always calling useCallCenterData() itself.
export default function CallQueuePage({ data }: CallQueuePageProps = {}) {
  return data ? <CallQueuePageView data={data} /> : <CallQueuePageWithData />;
}

function CallQueuePageWithData() {
  return <CallQueuePageView data={useCallCenterData()} />;
}

// Chasing driver payments is Recovery's job (Fleet, Finance and the payment
// follow-up), so there is no payment group in this queue. Since 18 Dec 2026
// the Call Center can SEE a driver's payments, read-only, on "Our drivers"
// (driver_money_viewer()), to answer a driver who calls about them.
type Group = 'followup' | 'onboarding' | 'checkin' | 'recent';

const GROUPS: { key: Group; title: string; hint: string; dot: string }[] = [
  { key: 'followup', title: 'Follow-ups', hint: 'Last call needed a follow-up, or Fleet flagged the driver.', dot: 'bg-orange-500' },
  { key: 'onboarding', title: 'Onboarding', hint: 'Applicants not driving yet — help them finish onboarding.', dot: 'bg-blue-500' },
  { key: 'checkin', title: 'Check-ins', hint: 'Active drivers not called in 7+ days (or never).', dot: 'bg-amber-400' },
  { key: 'recent', title: 'Called recently', hint: 'Nothing due.', dot: 'bg-gray-300 dark:bg-white/20' },
];

function CallQueuePageView({ data }: { data: ReturnType<typeof useCallCenterData> }) {
  const { drivers, logs, reasons, outcomes, scripts, loading, reload } = data;
  const [callDriver, setCallDriver] = useState<Driver | null>(null);
  const [showRecent, setShowRecent] = useState(false);

  // Each driver lands in exactly one group, most urgent purpose first.
  const grouped = useMemo(() => {
    const out: Record<Group, { driver: Driver; reasonLabel: string }[]> = { followup: [], onboarding: [], checkin: [], recent: [] };
    for (const d of drivers.filter((x) => x.stage !== 'inactive' && x.contract_status !== 'ended')) {
      const lastCall = logs.find((l) => l.driver_id === d.id) ?? null;
      const days = lastCall ? Math.floor((Date.now() - new Date(lastCall.created_at).getTime()) / 86400000) : null;
      const stage = d.stage; // already the effective stage (call_center_drivers)
      if (lastCall?.outcome?.needs_followup || stage === 'flagged') {
        out.followup.push({ driver: d, reasonLabel: lastCall?.outcome?.needs_followup ? `Follow-up: ${lastCall.outcome.label}` : 'Flagged by Fleet' });
      } else if (stage !== 'active') {
        out.onboarding.push({ driver: d, reasonLabel: `${STAGE_LABEL[stage]}${lastCall ? ` · called ${days === 0 ? 'today' : `${days}d ago`}` : ' · never called'}` });
      } else if (!lastCall || (days ?? 0) >= 7) {
        out.checkin.push({ driver: d, reasonLabel: lastCall ? `${days}d since last call` : 'Never called' });
      } else {
        out.recent.push({ driver: d, reasonLabel: `Called ${days === 0 ? 'today' : `${days}d ago`}` });
      }
    }
    for (const g of Object.values(out)) g.sort((a, b) => a.driver.full_name.localeCompare(b.driver.full_name));
    return out;
  }, [drivers, logs]);

  if (loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 skeleton rounded-xl" />)}</div>;

  const total = drivers.filter((x) => x.stage !== 'inactive' && x.contract_status !== 'ended').length;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
        <h2 className="text-base font-semibold flex items-center gap-2"><PhoneCall size={16} className="text-violet-600 dark:text-violet-300" /> Call Queue</h2>
        <p className="text-caption text-fg-subtle mt-0.5">Drivers to call, grouped by why. Click a driver to log the call.</p>
      </div>
        <HelpButton navKey="call_center_queue" title="the Call Queue" />
      </div>

      {total === 0 && (
        <div className="card p-10 text-center">
          <Phone size={26} className="text-fg-subtle mx-auto mb-2" />
          <p className="text-small text-fg-subtle">No drivers yet — Fleet adds them in the Driver Pipeline.</p>
        </div>
      )}

      {GROUPS.map((g) => {
        const list = grouped[g.key];
        if (list.length === 0 || (g.key === 'recent' && !showRecent)) return null;
        return (
          <section key={g.key} className="space-y-1.5">
            <div className="flex items-baseline gap-2">
              <span className={`w-2 h-2 rounded-full shrink-0 ${g.dot}`} />
              <h3 className="text-small font-semibold">{g.title} <span className="text-fg-subtle font-normal">({list.length})</span></h3>
              <p className="text-caption text-fg-subtle truncate">{g.hint}</p>
            </div>
            {list.map((q) => (
              <button key={q.driver.id} onClick={() => setCallDriver(q.driver)}
                className="w-full card p-3 flex items-center gap-3 text-left hover:shadow-md hover:border-brand/30 transition-all">
                <div className={`w-1.5 h-8 rounded-full shrink-0 ${g.dot}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-small font-medium truncate">{q.driver.full_name}</p>
                  <p className="text-micro text-fg-subtle">{q.driver.phone} · {STAGE_LABEL[q.driver.stage]}</p>
                </div>
                <span className={`text-micro font-medium shrink-0 ${g.key === 'recent' ? 'text-fg-subtle' : 'text-orange-600 dark:text-orange-400'}`}>{q.reasonLabel}</span>
                <Phone size={14} className="text-brand-500 shrink-0" />
              </button>
            ))}
          </section>
        );
      })}

      {grouped.recent.length > 0 && (
        <button onClick={() => setShowRecent((v) => !v)} className="btn-ghost text-caption">
          {showRecent ? 'Hide' : 'Show'} {grouped.recent.length} called recently
        </button>
      )}

      {callDriver && (
        <LogCallDrawer
          driver={callDriver}
          drivers={drivers}
          reasons={reasons}
          outcomes={outcomes}
          scripts={scripts}
          onClose={() => setCallDriver(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}
