import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { useDuties } from '../../lib/callTickets';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { Driver, supabase } from '../../lib/supabase';
import { kFormat, kigaliDay, kigaliHour, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { sundayOf, useRecoveryWeek, useRecoveryWeeks, weekLines } from '../../lib/recovery';
import { carTaken, latestCall, promiseState, usePaymentCalls } from '../../lib/paymentCalls';
import { STEP, step, Step } from '../../lib/fleetRules';
import { cardState, IDLE_LABEL, useCarCards } from '../../lib/carCards';
import { checksToday, daysTo, missingForms, papersSoon, toCheck, useCarCare } from '../../lib/carCare';
import { dayText, noReceipt, ownersOf, SERVICE, useExpenses, useOldDebts, useOwnerPays } from '../../lib/fleetMoney';
import { useFlags } from '../../lib/driverFlags';
import { useFinesLine } from '../../lib/finesPapers';
import { useCommLine } from '../../lib/messages';
import { useTransportLine } from '../../lib/transport';
import { useTeamMeeting } from '../../lib/rooms';
import { MeetNote } from '../meetings/MeetNote';
import { useSuccessLine } from '../../lib/success';
import { FLEET_AREA, inSentence, num, ScoreLine, useAsks, useCheckIns, useFleetScores } from '../../lib/checkIns';
import Modal from '../../components/Modal';
import LogCallDrawer from '../../components/fleet/LogCallDrawer';
import ExpenseModal from '../../components/fleetMoney/ExpenseModal';
import { HandoverModal } from '../../components/fleetMoney/CarForms';
import { AskBox } from '../../components/callCenter/AskBox';
import { shortName } from '../../lib/rota';
import { rwf, rwfShort } from '../../ui/kit';
import { GreenPanel, Need, NeedsYou, PanelRow, sentence, simpleButton, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';
import { fleetMeetingsDue } from '../fleetMoney/FleetMeetingsPage';
import { promiseBroken } from '../fleetMoney/OldDebtsPage';

const s = (n: number) => (n === 1 ? '' : 's');
const hm = (x: string) => kFormat(x, 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const TONE: Partial<Record<Step, string>> = { call: 'text-attention font-medium', meet: 'text-attention font-medium', stop: 'text-danger font-medium', change: 'text-danger font-medium' };

// The home of whoever collects, pays the owners, records the expenses and runs
// the cars (MD, 25 Dec 2026): what needs them now, then every car on one line.
export default function PlacideHome() {
  const { profile } = useAuth();
  const a = useAccess();
  const people = useCallCenterPeople();
  const lead = useDuties().car_recovery?.profile_id ?? '';
  const today = kigaliToday();
  const week = sundayOf(today);
  const weeks = useRecoveryWeeks();
  const rec = useRecoveryWeek(week);
  const { calls, reload: reloadCalls } = usePaymentCalls();
  const cards = useCarCards();
  const care = useCarCare();
  const expenses = useExpenses(shiftDay(today, -65));
  const owners = useOwnerPays();
  const debts = useOldDebts();
  const flags = useFlags();
  const line = useFinesLine().data;
  const comm = useCommLine().data;
  const rides = useTransportLine().data;
  const meet = useTeamMeeting('fleet').data;
  const drv = useSuccessLine().data;
  const checkIns = useCheckIns(shiftDay(today, -35), 60_000, 'fleet');
  const scores = useFleetScores(2);
  const asks = useAsks();
  const fineAlerts = useQuery({
    queryKey: ['fine-alerts-open'], refetchInterval: 5 * 60_000,
    queryFn: async () => { const { data, error } = await supabase.from('fine_alerts').select('id').is('closed_at', null); if (error) throw error; return (data ?? []).length; },
  });
  const tasks = useQuery({
    queryKey: ['fleet-lead-tasks', lead, today], enabled: !!lead, refetchInterval: 2 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('tasks').select('id, title, date, assigned_by, completed').eq('user_id', lead).eq('completed', false).lte('date', today).order('date').limit(20);
      if (error) throw error;
      return (data ?? []) as { id: string; title: string; date: string; assigned_by: string | null }[];
    },
  });
  const [calling, setCalling] = useState<{ id: string; name: string; phone: string | null; owes: number; mode: 'call' | 'take' | 'return' } | null>(null);
  const [all, setAll] = useState(false); // the six most urgent first
  const [picking, setPicking] = useState(false);
  const [spending, setSpending] = useState(false);
  const [handing, setHanding] = useState(false);

  // Each driver of the week on the ladder.
  const drivers = useMemo(() => (rec.data ? weekLines(rec.data, today) : []).filter((l) => !l.dw.left_on && l.driver?.vehicle_id && l.driver.contract_status !== 'ended').map((l) => {
    const taken = carTaken(calls, l.dw.driver_id), last = latestCall(calls, l.dw.driver_id);
    const takenOn = taken ? kigaliDay(taken.happened_at) : null;
    const yesterday = l.money.days.find((d) => d.day === shiftDay(today, -1));
    return {
      id: l.dw.driver_id, name: l.name.trim(), phone: l.driver?.phone ?? null, car: l.driver!.vehicle_id!, owes: l.money.owesNow, last,
      calledToday: !!last && kigaliDay(last.happened_at) === today,
      step: step({ owes: l.money.owesNow, rate: Number(l.dw.daily_rate), missedYesterday: yesterday?.state === 'unpaid' || yesterday?.state === 'part', agreedDay: l.dw.next_payment_on ?? null,
        promise: last ? promiseState(last, l.pays as never) : null, takenOn, paidSince: !!takenOn && l.pays.some((p) => p.paid_date >= takenOn) }, today),
    };
  }), [rec.data, calls, today]);

  const cars = cards.data ?? [];
  const o = ownersOf(owners.data ?? [], today);
  const collected = (rec.data?.payments ?? []).reduce((n, p) => n + Number(p.amount), 0);
  const missing = Math.max(0, o.needed - collected);
  const spent = (expenses.data ?? []).filter((e) => e.status === 'paid' && e.spent_on >= week);
  const bare = (expenses.data ?? []).filter((e) => noReceipt(e, today));
  const yes = (expenses.data ?? []).filter((e) => e.status === 'approved');
  const score = scores.data?.[0];
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();

  const by = (x: Step) => drivers.filter((d) => d.step === x);
  const list = (l: { name: string }[]) => l.slice(0, 3).map((d) => shortName(d.name)).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '');
  const open = (d: typeof drivers[number], mode: 'call' | 'take' | 'return' = 'call') => setCalling({ id: d.id, name: d.name, phone: d.phone, owes: d.owes, mode });
  const toCall = by('call').filter((d) => !d.calledToday), toMeet = by('meet').filter((d) => !d.calledToday);
  const due = checkIns.data ? fleetMeetingsDue(checkIns.data, a.isMd, today) : [];
  const openMeeting = checkIns.data?.find((c) => c.status === 'open' && c.day === today);
  const decide = (flags.data ?? []).filter((f) => f.step === 'placide');
  const checks = care.data ? checksToday(toCheck(cars, care.data.checks, today).length, care.data.checks.filter((c) => c.day === today).length, today) : 0;
  const lateRepairs = care.data?.repairs.filter((r) => !r.out_on && r.due_on < today) ?? [];
  const ended = care.data ? papersSoon(care.data.papers, today).filter((p) => daysTo(p.ends_on!, today) <= 3) : [];
  const forms = care.data ? missingForms(care.data) : [];
  const payNow = o.toPay.filter((x) => (x.item!.pay_on ?? '') <= today);
  const oldBroken = (debts.data ?? []).filter((d) => !d.followed && (!d.promised_at || promiseBroken(d)));
  const lastWeek = weeks.data?.[0];
  const plate = (id: string) => cars.find((c) => c.id === id)?.plate ?? 'a car';

  const needs: Need[] = [
    ...(lastWeek && lastWeek.week_start < week ? [{ id: 'week', title: lastWeek.status === 'open' ? 'Close last week' : 'The new week is not open yet', note: lastWeek.status === 'open' ? 'Then the new one opens by itself, with every balance' : 'It opens by itself on Sunday from 05:00', button: 'Open', to: '/recovery/weeks' }] : []),
    ...(due.includes('daily') || due.includes('weekly') || openMeeting ? [{ id: 'meet', title: due.includes('weekly') ? 'Weekly review with Administration, 45 minutes' : 'Meet Administration, 15 minutes', note: MeetNote(meet), button: openMeeting ? 'Open' : 'Start', to: openMeeting ? `/fleet/meetings?m=${openMeeting.id}` : '/fleet/meetings' }] : []),
    ...by('stop').map((d): Need => ({ id: `stop-${d.id}`, title: `Stop ${plate(d.car)}: ${shortName(d.name)} owes ${rwf(d.owes)}`, note: d.last ? `Three unpaid days or a plan not kept. Last call ${dayText(kigaliDay(d.last.happened_at))}` : 'Three unpaid days, and nobody has called yet', button: 'Take the car', onClick: () => open(d, 'take') })),
    ...by('change').map((d): Need => ({ id: `change-${d.id}`, title: `Give ${plate(d.car)} to another driver`, note: `${shortName(d.name)} has not paid since the car stopped`, button: 'Hand over', onClick: () => setHanding(true) })),
    ...(toCall.length ? [{ id: 'call', title: `Call ${toCall.length} driver${s(toCall.length)} who did not pay yesterday`, note: list(toCall), button: 'Call', onClick: () => (toCall.length === 1 ? open(toCall[0]) : setPicking(true)) }] : []),
    ...(toMeet.length ? [{ id: 'meetd', title: `Meet ${list(toMeet)}`, note: 'Two unpaid days or a promise not kept. Write the plan together', button: 'Write it', onClick: () => (toMeet.length === 1 ? open(toMeet[0]) : setPicking(true)) }] : []),
    ...(payNow.length ? [{ id: 'pay', title: `Pay ${payNow.length} owner${s(payNow.length)} today`, note: payNow.map((x) => x.owner).slice(0, 3).join(', '), button: 'Pay', to: '/fleet/owners' }] : []),
    ...(o.prepare.length && dow >= 1 ? [{ id: 'list', title: `Send the owners’ list: ${o.prepare.length} payment${s(o.prepare.length)}`, note: dow <= 2 ? 'Before Tuesday 12:00. It is ready by itself' : 'Late: it was for Tuesday 12:00', button: 'Check it', to: '/fleet/owners' }] : []),
    ...(decide.length ? [{ id: 'flags', title: `Decide on ${decide.length} flagged driver${s(decide.length)}`, note: 'Within two days', button: 'Decide', to: '/call-center/driver-follow-up' }] : []),
    ...(fineAlerts.data ? [{ id: 'fines', title: `${fineAlerts.data} fine${s(fineAlerts.data)} not paid in time`, note: 'One more day at most, then the car stops', button: 'Open', to: '/recovery/fines' }] : []),
    ...(drv?.mine ? [{ id: 'dprob', title: `${drv.mine} driver${s(drv.mine)} wait${drv.mine === 1 ? 's' : ''} for your answer`, note: drv.mine_late ? `${drv.mine_late} late. A payment, the garage or a day off` : 'A payment, the garage or a day off', button: 'Answer', to: '/driver-problems' }] : []),
    ...(drv?.ready && drv.idle ? [{ id: 'dready', title: `${drv.ready} good driver${s(drv.ready)} ready, ${drv.idle} car${s(drv.idle)} without a driver`, note: 'They had the first call. You decide who gets a car', button: 'Choose', to: '/call-center/driver-success?t=people' }] : []),
    ...(comm?.mine ? [{ id: 'asked', title: `${comm.mine} question${s(comm.mine)} from the Call Center`, note: 'A customer, driver or owner waits for your answer', button: 'Answer', to: '/call-center/messages' }] : []),
    ...(comm?.to_check && dow >= 1 ? [{ id: 'onews', title: `Check the money of ${comm.to_check} owner${s(comm.to_check)}`, note: 'Then their weekly news can go out, on Monday', button: 'Check', to: '/call-center/write?t=owners' }] : []),
    ...(line?.unknown ? [{ id: 'drove', title: `Who had the car? ${line.unknown} fine${s(line.unknown)} without a driver`, note: 'So the right person pays it', button: 'Say who', to: '/call-center/fines' }] : []),
    ...(line?.unsettled ? [{ id: 'paidby', title: `Who paid ${line.unsettled} cleared fine${s(line.unsettled)}?`, note: 'The driver or Kivu Ride', button: 'Answer', to: '/call-center/fines' }] : []),
    ...(line?.to_confirm ? [{ id: 'dpapers', title: `Confirm ${line.to_confirm} driver paper${s(line.to_confirm)}`, note: 'Contracts and termination letters: check the names and dates', button: 'Confirm', to: '/call-center/papers?t=drivers' }] : []),
    ...(line?.returned && !a.isMd ? [{ id: 'dback', title: `${line.returned} driver paper${s(line.returned)} sent back to you`, note: 'Correct it and add it again', button: 'Open', to: '/call-center/papers?t=drivers' }] : []),
    ...(yes.length ? [{ id: 'yes', title: `Administration said yes: pay ${yes.length} expense${s(yes.length)}`, note: yes.map((e) => `${SERVICE[e.service]} ${rwf(e.amount)}`).slice(0, 2).join(', '), button: 'Pay', to: '/fleet/expenses' }] : []),
    ...(rides?.to_pay ? [{ id: 'motos', title: `Pay the moto riders: ${rides.to_pay} week${s(rides.to_pay)}`, note: 'The rides are counted and the missed ones taken off', button: 'Pay', to: '/call-center/transport?t=pay' }] : []),
    ...(rides?.no_price ? [{ id: 'mprice', title: `Agree the weekly price with ${rides.no_price} moto rider${s(rides.no_price)}`, note: 'Then write it, so each week can be paid', button: 'Write it', to: '/call-center/transport?t=places' }] : []),
    ...(bare.length ? [{ id: 'bare', title: `${bare.length} receipt${s(bare.length)} missing`, note: bare.map((e) => `${SERVICE[e.service]} ${rwf(e.amount)}`).slice(0, 2).join(', '), button: 'Add', to: '/fleet/expenses' }] : []),
    ...(ended.length ? [{ id: 'papers', title: `Car papers: ${ended.map((p) => p.plate).slice(0, 3).join(', ')}${ended.length > 3 ? ` and ${ended.length - 3} more` : ''}`, note: 'Ended or ending now. A car with no insurance must not drive', button: 'Open', to: '/fleet/care' }] : []),
    ...(lateRepairs.length ? [{ id: 'repairs', title: `${lateRepairs.length} car${s(lateRepairs.length)} should be back from the garage`, note: lateRepairs.map((r) => plate(r.vehicle_id)).join(', '), button: 'Open', to: '/fleet/care' }] : []),
    ...(forms.length ? [{ id: 'forms', title: `${forms.length} handover form${s(forms.length)} missing`, note: forms.map((f) => plate(f.vehicle_id)).join(', '), button: 'Fill in', to: '/fleet/care' }] : []),
    ...(checks > 0 && dow !== 0 ? [{ id: 'checks', title: `Check ${checks} car${s(checks)} today`, note: 'Three minutes each, so every car is seen each week', button: 'Start', to: '/fleet/care' }] : []),
    ...(oldBroken.length ? [{ id: 'debts', title: `${oldBroken.length} old debt${s(oldBroken.length)} without a date to pay`, note: rwf(oldBroken.reduce((n, d) => n + d.owes, 0)), button: 'Open', to: '/recovery/old-debts' }] : []),
    ...(o.old.length ? [{ id: 'old', title: `Mark ${o.old.length} older owner payment${s(o.old.length)}`, note: 'Paid or not? Use the bank statement', button: 'Open', to: '/fleet/owners' }] : []),
  ];
  const loading = rec.isLoading || owners.isLoading || care.isLoading || expenses.isLoading || cards.isLoading;
  const failed = rec.error || owners.error || care.error || expenses.error || cards.error;
  const others = (tasks.data ?? []).filter((t) => t.assigned_by && t.assigned_by !== lead);
  const me = a.isMd ? people.name(lead) : shortName(profile?.full_name ?? '');

  return (
    <SimplePage over={`${kFormat(Date.now(), 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Cars, drivers’ money and expenses.`}
      title={a.isMd ? `${me}’s work today` : sentence(kigaliHour(Date.now()), me, loading ? null : needs.length)}>
      {failed && <p role="alert" className="text-danger">Some of this page could not be loaded. Reload it in a moment.</p>}
      <div className="-mt-6 flex flex-wrap gap-3">
        <Link to="/recovery?pay=1" className={simpleButton}>Record a payment</Link>
        <button type="button" className={simpleButton} onClick={() => setSpending(true)}>Record an expense</button>
        <button type="button" className={simpleButton} onClick={() => setHanding(true)}>Hand over a car</button>
        <button type="button" className={simpleButton} onClick={() => setPicking(true)}>Call a driver</button>
      </div>
      <SimpleTop>
        <div>
          <NeedsYou items={all ? needs : needs.slice(0, 6)} loading={loading} />
          {!loading && needs.length > 6 && <button type="button" className="link min-h-[44px] mt-2" onClick={() => setAll((x) => !x)}>{all ? 'Show the first six' : `Show ${needs.length - 6} more`}</button>}
        </div>
        <GreenPanel label="Collected this week" value={rec.isLoading ? '…' : rwf(collected)}>
          <div className="mt-6">
            <PanelRow label="Owners still need" value={owners.isLoading ? '…' : rwf(o.needed)} to="/fleet/owners" />
            {missing > 0 && !loading && <PanelRow label="Missing" value={rwf(missing)} to="/fleet/owners" />}
            <PanelRow label="Paid to owners" value={rwf(o.paid.reduce((n, x) => n + Number(x.item!.amount) - Number(x.item!.deduct), 0))} to="/fleet/owners" />
            <PanelRow label="Expenses" value={rwf(spent.reduce((n, e) => n + e.amount, 0))} to="/fleet/expenses" />
            <PanelRow label="Drivers owe" value={rwf(drivers.reduce((n, d) => n + Math.max(0, d.owes), 0))} to="/recovery" />
            <PanelRow label="Old debts" value={debts.data ? rwf(debts.data.reduce((n, d) => n + d.owes, 0)) : '…'} to="/recovery/old-debts" />
          </div>
        </GreenPanel>
      </SimpleTop>

      <SimpleSection title="Every car" right={<Link to="/fleet/care" className="link inline-flex items-center min-h-[44px]">Checks and repairs</Link>}>
        {cards.isLoading ? <div className="space-y-3 pt-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 skeleton rounded-[10px]" />)}</div> : <ul className="divide-y divide-line border-b border-line">
          {cars.map((c) => {
            const on = drivers.filter((d) => d.car === c.id), st = cardState(c), r = care.data?.repairs.find((x) => x.vehicle_id === c.id && !x.out_on);
            const worst = on.reduce<typeof drivers[number] | null>((w, d) => (!w || d.owes > w.owes ? d : w), null);
            const why = st === 'company' ? `With ${c.company}` : st === 'stopped' ? `${IDLE_LABEL[c.idle_reason!] ?? 'Stopped'}${c.idle_since ? ` since ${dayText(c.idle_since)}` : ''}${r ? `, back ${dayText(r.due_on)}` : ''}` : st === 'no_driver' ? 'No driver' : null;
            const bad = st === 'stopped' || st === 'no_driver';
            return { c, on, worst, why, bad, rank: worst && ['stop', 'change', 'meet', 'call'].includes(worst.step) ? 0 : bad ? 1 : 2 };
          }).sort((x, y) => x.rank - y.rank || (y.worst?.owes ?? 0) - (x.worst?.owes ?? 0) || x.c.plate.localeCompare(y.c.plate)).map(({ c, on, worst, why, bad }) => (
            <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[120px_minmax(0,1fr)_minmax(0,1.2fr)_130px] items-center gap-x-5 gap-y-1 py-3">
              <Link to={`/fleet/cars/${c.id}`} className="font-semibold hover:underline underline-offset-4 inline-flex items-center min-h-[36px]">{c.plate}</Link>
              <span className="col-span-2 md:col-span-1 order-3 md:order-none text-fg-muted truncate">{on.length ? on.map((d) => d.name).join(', ') : c.drivers.map((d) => d.name.trim()).join(', ') || 'Nobody'}</span>
              <span className={`col-span-2 md:col-span-1 order-4 md:order-none text-[15px] ${bad ? 'text-danger' : TONE[worst?.step ?? 'ok'] ?? 'text-fg-muted'}`}>{why ?? (worst ? STEP[worst.step] : 'Not in this week’s list')}{!why && worst?.calledToday && worst.last ? <span className="font-normal text-fg-muted">. Called {hm(worst.last.happened_at)}</span> : null}</span>
              <span className="text-right">{worst && worst.owes > 0 ? <button type="button" className="min-h-[36px] font-semibold text-danger tabular-nums hover:underline underline-offset-4" onClick={() => open(worst)} aria-label={`Call ${worst.name}, who owes ${rwf(worst.owes)}`}>{rwf(worst.owes)}</button> : worst && worst.owes < 0 ? <span className="text-success tabular-nums">{rwfShort(-worst.owes)} ahead</span> : null}</span>
            </li>))}
        </ul>}
      </SimpleSection>

      <SimpleSection title={a.isMd ? 'Their week' : 'My week'} right={<Link to="/fleet/results" className="link inline-flex items-center min-h-[44px]">See every number</Link>}>
        {scores.error ? <p className="py-3 text-fg-muted">The score could not be loaded.</p> : !score ? <div className="h-28 skeleton rounded-[10px]" /> : (
          <div className="mt-3 grid gap-8 sm:grid-cols-[180px_minmax(0,1fr)] items-start">
            <div><p className="text-[44px] leading-none font-semibold tabular-nums tracking-[-0.02em]">{score.score ?? 'None'}</p><p className="mt-2 text-fg-muted">{score.score === null ? 'yet, nothing to count' : score.learning ? 'of 100, learning weeks: it does not count yet' : 'of 100'}</p></div>
            <dl className="divide-y divide-line border-y border-line">{(['team', 'duties', 'promises'] as ScoreLine['area'][]).map((k) => {
              const l = score.lines.filter((x) => x.area === k && x.points !== null && x.max), worst = l.filter((x) => !x.ok).sort((x, y) => (y.max - y.points!) - (x.max - x.points!))[0];
              return <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 py-3"><dt className="font-medium">{FLEET_AREA[k]}<span className="block text-[14px] font-normal text-fg-muted">{!l.length ? 'Nothing to count yet' : worst ? `To improve: ${inSentence(worst.label)}, ${num(worst.have)} of ${num(worst.total ?? 0)}` : 'All on track'}</span></dt><dd className="tabular-nums font-semibold">{l.length ? `${num(l.reduce((n, x) => n + x.points!, 0))} of ${l.reduce((n, x) => n + x.max, 0)}` : ''}</dd></div>; })}</dl>
          </div>)}
      </SimpleSection>

      <SimpleSection title="From other teams" right={<Link to="/me/tasks" className="link inline-flex items-center min-h-[44px]">{a.isMd ? 'Tasks' : 'My tasks'}</Link>}>
        <ul className="divide-y divide-line border-b border-line">
          {others.slice(0, 6).map((t) => <li key={t.id} className="flex justify-between gap-6 py-3.5"><span className="font-medium">{t.title}</span><span className={`shrink-0 text-[14px] ${t.date < today ? 'text-danger' : 'text-fg-muted'}`}>{people.name(t.assigned_by!)}{t.date < today ? `, since ${dayText(t.date)}` : ''}</span></li>)}
          {!others.length && <li className="py-4 text-fg-muted">Nobody waits for you.</li>}
        </ul>
      </SimpleSection>

      <AskBox asks={(asks.data ?? []).filter((x) => x.from_id === lead)} name={people.name} />

      {picking && <PickDriver drivers={drivers} onClose={() => setPicking(false)} onPick={(d) => { setPicking(false); open(d); }} />}
      {calling && <LogCallDrawer driver={{ id: calling.id, full_name: calling.name, phone: calling.phone } as Driver} owes={Math.max(0, calling.owes)} mode={calling.mode} canTake onClose={() => setCalling(null)} onSaved={() => { void reloadCalls(); void rec.refetch(); }} />}
      {spending && <ExpenseModal onClose={() => setSpending(false)} />}
      {handing && <HandoverModal onClose={() => setHanding(false)} />}
    </SimplePage>
  );
}

function PickDriver<T extends { id: string; name: string; phone: string | null; owes: number; step: Step; calledToday: boolean }>({ drivers, onPick, onClose }: { drivers: T[]; onPick: (d: T) => void; onClose: () => void }) {
  const order: Step[] = ['stop', 'meet', 'call', 'change', 'plan', 'part', 'stopped', 'ok'];
  return (
    <Modal open onClose={onClose} title="Call a driver" subtitle="Call, then write what they said" maxWidth="max-w-lg">
      <ul className="divide-y divide-line border-y border-line text-[16px]">{[...drivers].sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step) || b.owes - a.owes).map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3.5"><div className="flex-1 min-w-[190px]"><p className="font-medium">{d.name}</p><p className={`text-[14px] ${TONE[d.step] ?? 'text-fg-muted'}`}>{d.owes > 0 ? `${rwf(d.owes)}. ` : ''}{STEP[d.step]}{d.calledToday ? ', called today' : ''}</p></div>
          {d.phone && <a className={simpleButton} href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>Call</a>}<button type="button" className={simpleButton} onClick={() => onPick(d)}>Write it</button></li>))}</ul>
    </Modal>
  );
}
