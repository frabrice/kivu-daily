import { useMemo, useState } from 'react';
import {
  Banknote, BedDouble, CalendarOff, Car, CircleDollarSign, FileText, Gavel, History, LayoutGrid, PauseCircle, Pencil, Phone, Truck,
  UserX, Wallet, XCircle, RotateCcw, FileSignature, SunMoon, SlidersHorizontal, CalendarClock, CalendarCheck2, PhoneCall, KeyRound, CarFront,
} from 'lucide-react';
import LogCallDrawer from '../../components/fleet/LogCallDrawer';
import { usePaymentCalls, callsOf, latestCall, carTaken, callLine, promiseState, lastPayment, toneClass, canTakeCar, OUTCOME_LABEL, callDay, callTime } from '../../lib/paymentCalls';
import { kigaliToday } from '../../lib/kigali';
import { useAccess } from '../../os/access';
import AdjustBalanceModal from '../../components/fleet/AdjustBalanceModal';
import { EntityViewProps } from '../../os/peek';
import { EntityLink, useEntityMeta } from '../../os/EntityLink';
import { useAuth } from '../../lib/auth';
import { useDuties } from '../../lib/callTickets';
import {
  useFleetData, canEditFleet, canChangeDriverModel, driverTermsLabel, canRecordPause, computeDepositStanding, STAGES, effectiveStage, REST_DAYS, PAUSE_REASON_LABEL, formatDateLabelSafe,
  fineAmountPaid, pauseOn, CONTRACT_EVENT_LABEL, canSeeDriverPayments } from '../../lib/fleet';
import { addDays, driverDay, endDateOf, onContract, today } from '../../lib/performance';
import { Box, Details, EmptyState, Heatmap, HeatCell, Label, ObjectLayout, PageHeader, StatCard, StatGrid, Timeline, TimelineItem, UnderlineTabs, rwf } from '../../ui/kit';
import DriverProfilePage from '../fleet/DriverProfilePage';
import DriverDrawer from '../../components/fleet/DriverDrawer';
import LogDepositDrawer from '../../components/fleet/LogDepositDrawer';
import PauseDrawer from '../../components/fleet/PauseDrawer';
import DriverCasesList from '../../components/callTickets/DriverCasesList';
import DriverDocumentsSection from '../../components/fleet/DriverDocumentsSection';
import EndContractDrawer from '../../components/fleet/EndContractDrawer';
import RenewContractDrawer from '../../components/fleet/RenewContractDrawer';
import ChangeModelDrawer from '../../components/fleet/ChangeModelDrawer';
import { AddLegalDocModal, LegalDocsBox } from '../../components/legal/LegalDocFields';
import { LEGAL_KIND, LegalKind, missingForDriver, useLegalDocs } from '../../lib/legalDocs';
import DriverCallLog from '../../components/fleet/DriverCallLog';

type Tab = 'overview' | 'money' | 'promises' | 'contract' | 'cases' | 'documents';
const DAY_COLOR = { paid: '#2a78d6', unpaid: '#eb6834', paused: '#1baf7a', rest: 'rgb(var(--c-line-strong))', none: 'rgb(var(--c-line-muted))' };

// A driver as one object: who they are, how they pay, their days off,
// fines, cases and contract - with everything Fleet can do to them.
export default function DriverEntity({ id, mode }: EntityViewProps) {
  const { profile } = useAuth();
  const duties = useDuties();
  const fleet = useFleetData();
  const { drivers, vehicles, deposits, fines, finePayments, contractEvents, driverDocuments, loading, reload } = fleet;
  const driver = drivers.find((d) => d.id === id) ?? null;
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [ending, setEnding] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [shifting, setShifting] = useState(false);
  const [adding, setAdding] = useState<LegalKind | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const access = useAccess();
  const canAdjust = access.isMd || access.in('finance', 'fleet') || access.grants.has('adjust_balances');
  const legal = useLegalDocs();
  const canEdit = canEditFleet(profile);
  const canChangeModel = canChangeDriverModel(profile);
  const canPause = canRecordPause(profile, duties);
  // Calls, promises and the car taken back (MD, 26 Nov 2026).
  const { calls, reload: reloadCalls } = usePaymentCalls();
  const [calling, setCalling] = useState<'call' | 'take' | 'return' | null>(null);
  const isFollowup = duties.driver_payment_followup?.profile_id === profile?.id;
  // The Call Center logs payment calls too (the database allows it, except taking the car), so
  // Recovery and the Call Center share one call log (dashboard review, Dec 2026).
  const canCall = canEdit || profile?.department?.slug === 'finance' || profile?.department?.slug === 'call_center' || isFollowup;
  const canTake = canTakeCar(profile, isFollowup);
  const showMoney = canSeeDriverPayments(profile);
  useEntityMeta('driver', id, mode, driver?.full_name, driver?.vehicle?.plate_number);

  const t = today();
  const deps = useMemo(() => deposits.filter((d) => d.driver_id === id), [deposits, id]);
  const myEvents = useMemo(() => contractEvents.filter((e) => e.driver_id === id), [contractEvents, id]);
  const days = useMemo(() => {
    if (!driver?.start_date) return [] as { day: string; state: keyof typeof DAY_COLOR }[];
    const end = endDateOf(driver, myEvents);
    const out: { day: string; state: keyof typeof DAY_COLOR }[] = [];
    for (let i = 90; i >= 0; i--) {
      const day = addDays(t, -i);
      out.push({ day, state: onContract(driver, end, day) ? driverDay(driver, deps, day) : 'none' });
    }
    return out;
  }, [driver, deps, myEvents, t]);

  // The whole contract: working days so far, and how many of them are fully paid.
  const contractDays = useMemo(() => {
    if (!driver?.start_date || driver.start_date > t) return null;
    const end = endDateOf(driver, myEvents);
    const last = end && end < t ? end : t;
    let worked = 0, paid = 0;
    for (let day = driver.start_date; day <= last; day = addDays(day, 1)) {
      const st = driverDay(driver, deps, day);
      if (st === 'paid' || st === 'unpaid') { worked++; if (st === 'paid') paid++; }
    }
    return { worked, paid };
  }, [driver, deps, myEvents, t]);

  if (loading) return <div className="p-4 space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-20 skeleton rounded-card" />)}</div>;
  if (!driver) return <EmptyState icon={Truck} title="Driver not found" body="They may have been removed, or you don't have access." />;

  const standing = computeDepositStanding(driver, deps);
  const myLegal = legal.docs.filter((x) => x.driver_id === id);
  const missingDoc = legal.loading ? null : missingForDriver(driver, legal.docs);
  const isEnded = driver.contract_status === 'ended';
  const stage = STAGES.find((s) => s.key === effectiveStage(driver));
  const last30 = days.slice(-30);
  const count = (list: typeof days, s: string) => list.filter((d) => d.state === s).length;
  const paid90 = count(days, 'paid'), unpaid90 = count(days, 'unpaid');
  const reliability = paid90 + unpaid90 ? Math.round((paid90 / (paid90 + unpaid90)) * 100) : null;
  const myFines = fines.filter((f) => f.driver_id === id);
  const finesOwed = myFines.reduce((s, f) => s + Math.max(0, f.amount - fineAmountPaid(f.id, finePayments)), 0);
  const car = driver.vehicle_id ? vehicles.find((v) => v.id === driver.vehicle_id) ?? null : null;
  const coDriver = driver.vehicle_id ? drivers.find((d) => d.vehicle_id === driver.vehicle_id && d.id !== id && d.contract_status === 'active') ?? null : null;
  const pausedNow = pauseOn(driver.pauses, t);
  const weekly = Array.from({ length: 8 }, (_, w) => deps.filter((d) => d.paid_date > addDays(t, -7 * (8 - w)) && d.paid_date <= addDays(t, -7 * (7 - w))).reduce((s, d) => s + Number(d.amount), 0));

  const myCalls = callsOf(calls, id);
  const taken = carTaken(calls, id);
  const lastCall = latestCall(calls, id);
  const lastPaid = lastPayment(driver, deps);
  const todayK = kigaliToday();
  const status = !isEnded && taken ? <Label tone="danger" icon={CarFront}>Car taken back</Label> : isEnded ? <Label tone="neutral" icon={UserX}>Contract ended</Label>
    : pausedNow ? <Label tone="attention" icon={PauseCircle}>Paused · {PAUSE_REASON_LABEL[(pausedNow.reason ?? 'other') as keyof typeof PAUSE_REASON_LABEL]}</Label>
    : !driver.start_date ? <Label>Not started</Label>
    : standing.isCleared ? <Label tone="success">Paid up</Label>
    : standing.payToday ? <Label tone="attention">Pay today</Label> : <Label tone="danger">Not paid up</Label>;

  const cells: HeatCell[] = days.map((d) => ({
    day: d.day, state: d.state,
    title: `${new Date(`${d.day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${{ paid: 'Paid for', unpaid: 'Driven without payment', paused: 'Day off (paused)', rest: 'Rest day', none: 'Not on contract' }[d.state]}`,
  }));

  const timeline: TimelineItem[] = [
    ...deps.map((d) => ({ id: `d${d.id}`, at: d.created_at, icon: Banknote, tone: (d.status === 'pending' ? 'attention' : 'success') as TimelineItem['tone'], title: <>Paid <b>{rwf(Number(d.amount))}</b>{d.status === 'pending' ? ' · waiting for Finance to confirm' : ''}</>, body: d.paid_date !== d.created_at.slice(0, 10) ? `Payment date ${formatDateLabelSafe(d.paid_date)}` : undefined })),
    ...(driver.pauses ?? []).map((p) => ({ id: `p${p.id}`, at: p.created_at, icon: CalendarOff, tone: (p.approval_status === 'rejected' ? 'danger' : 'accent') as TimelineItem['tone'], title: <>Days off: {PAUSE_REASON_LABEL[p.reason]} · {formatDateLabelSafe(p.start_date)}{p.end_date ? ` → ${formatDateLabelSafe(p.end_date)}` : ' (open)'}</>, body: `${p.approval_status === 'pending' ? 'Waiting for approval' : p.approval_status === 'approved' ? 'Approved' : 'Rejected'}${p.note ? ` · ${p.note}` : ''}` })),
    ...(driver.balance_adjustments ?? []).map((x) => ({ id: `a${x.id}`, at: x.at, icon: SlidersHorizontal, tone: 'attention' as const,
      title: <>Adjusted by {x.by_name ?? 'someone'}: {x.kind === 'amount' ? <>{Number(x.amount) > 0 ? 'credit' : 'charge'} of <b>{rwf(Math.abs(Number(x.amount)))}</b></> : <>may drive until <b>{formatDateLabelSafe(x.until!)}</b></>}</>,
      body: `${x.reason}${x.before && x.after ? ` · owes ${rwf(x.before.owes ?? 0)} → ${rwf(x.after.owes ?? 0)}, behind ${rwf(x.before.behind ?? 0)} → ${rwf(x.after.behind ?? 0)}` : ''}` })),
    ...myFines.map((f) => ({ id: `f${f.id}`, at: f.created_at, icon: Gavel, tone: 'danger' as const, title: <>Fined <b>{rwf(f.amount)}</b></>, body: f.reason })),
    ...myEvents.map((e) => ({ id: `e${e.id}`, at: e.created_at, icon: History, tone: 'neutral' as const, title: <>{CONTRACT_EVENT_LABEL[e.event_type] ?? e.event_type}</>, body: [e.reason, e.details].filter(Boolean).join(' — ') })),
    { id: 'start', at: driver.created_at, icon: Truck, tone: 'neutral' as const, title: <>Added to Kivu Daily</> },
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, mode === 'peek' ? 8 : 40);

  const restDay = driver.rest_day ? REST_DAYS.find((r) => r.key === driver.rest_day)?.label : null;
  const side = (
    <Box title="Details" padded>
      <Details items={[
        { label: 'Car', value: car ? <EntityLink type="car" id={car.id} label={car.plate_number} /> : 'No car' },
        { label: 'Model', value: driver.shift || driver.model !== 'one_shift' ? driverTermsLabel(driver) : null },
        { label: 'Shares the car with', value: coDriver ? <EntityLink type="driver" id={coDriver.id} label={coDriver.full_name} /> : null },
        { label: 'Phone', value: <a href={`tel:${driver.phone}`} className="link flex items-center gap-1"><Phone size={12} />{driver.phone}</a> },
        { label: 'Stage', value: stage ? <span style={{ color: stage.color }} className="font-medium">{stage.label}</span> : null },
        { label: 'Started', value: driver.start_date ? formatDateLabelSafe(driver.start_date) : 'Not set' },
        { label: 'Rest day', value: restDay ? <span className="flex items-center gap-1"><BedDouble size={12} />{restDay}</span> : 'Not set' },
        { label: 'Usual pay day', value: driver.payment_day ? REST_DAYS.find((r) => r.key === driver.payment_day)?.label ?? driver.payment_day : 'Not set' },
        { label: 'Initial deposit', value: driver.initial_deposit_paid ? `${rwf(driver.initial_deposit_amount ?? 0)}${driver.initial_deposit_date ? ` · ${formatDateLabelSafe(driver.initial_deposit_date)}` : ''}` : Number(driver.collateral_amount ?? 0) > 0 ? 'None (pays collateral)' : 'Not paid' },
        // Collateral (MD, 27 Nov 2026): held, never counted as paying for days.
        { label: 'Collateral', value: Number(driver.collateral_amount ?? 0) > 0 ? (
          <span>
            <b>{rwf(Number(driver.collateral_amount))}</b>{driver.collateral_date ? ` · ${formatDateLabelSafe(driver.collateral_date)}` : ''}
            <span className="block text-caption text-fg-muted">
              {driver.collateral_settled_on
                ? `Settled ${formatDateLabelSafe(driver.collateral_settled_on)}: ${rwf(Number(driver.collateral_returned ?? 0))} given back${Number(driver.collateral_kept ?? 0) > 0 ? `, ${rwf(Number(driver.collateral_kept))} kept (${driver.collateral_kept_reason || 'no reason given'})` : ''}`
                : 'Held — given back at the end if nothing is owed'}
            </span>
          </span>
        ) : 'None' },
        { label: 'Notes', value: driver.notes },
      ]} />
    </Box>
  );

  const stats = (
    <StatGrid cols={mode === 'peek' ? 2 : 4}>
      <StatCard label="Owes now" icon={Wallet} value={rwf(standing.owes)} tone={standing.owes ? (standing.payToday ? 'attention' : 'danger') : undefined}
        sub={standing.dailyRule ? (standing.paidThrough ? `Paid to ${formatDateLabelSafe(standing.paidThrough)}` : 'Nothing paid yet') : standing.weekBehind ? `${rwf(standing.weekBehind)} behind this week` : 'Nothing behind this week'} />
      <StatCard label="Next payment" icon={CalendarClock} value={standing.nextDueDate ? formatDateLabelSafe(standing.nextDueDate) : '—'}
        sub={standing.graceUntil ? `May drive until then (adjusted)` : standing.nextDueAmount ? `${rwf(standing.nextDueAmount)} due${standing.dailyRule && standing.nextUnpaidDay ? ` for ${formatDateLabelSafe(standing.nextUnpaidDay)}` : ''}` : 'Nothing due'} />
      <StatCard label="Days worked · fully paid" icon={CalendarCheck2} value={contractDays ? `${contractDays.worked} · ${contractDays.paid}` : '—'} tone={contractDays && contractDays.paid < contractDays.worked ? 'danger' : undefined}
        sub={contractDays ? (contractDays.worked - contractDays.paid ? `${contractDays.worked - contractDays.paid} working day${contractDays.worked - contractDays.paid === 1 ? '' : 's'} not paid since the start` : 'Every working day paid since the start') : 'Not started'} />
      <StatCard label="Paid on time (90 days)" icon={CircleDollarSign} value={reliability === null ? '—' : `${reliability}%`} tone={reliability !== null && reliability < 80 ? 'danger' : 'success'} sub={`${paid90} paid · ${unpaid90} driven unpaid`} />
      <StatCard label="Days lost (30 days)" icon={XCircle} value={count(last30, 'unpaid')} tone={count(last30, 'unpaid') ? 'danger' : undefined} sub={`${count(last30, 'paused')} days off · ${count(last30, 'rest')} rest days`} />
      <StatCard label="Last paid" icon={Banknote} value={lastPaid ? formatDateLabelSafe(lastPaid.date) : 'Never'} sub={lastPaid ? `${rwf(lastPaid.amount)}${lastPaid.pending ? ' · not confirmed yet' : ''}` : 'No payment recorded'} />
      <StatCard label="Latest call / promise" icon={PhoneCall} value={taken ? 'Car taken back' : lastCall ? OUTCOME_LABEL[lastCall.outcome] : 'No call yet'}
        tone={taken || (lastCall && promiseState(lastCall, deposits) === 'broken') ? 'danger' : lastCall && promiseState(lastCall, deposits) === 'pending' ? 'attention' : undefined}
        sub={taken ? callLine(taken, deposits, todayK).text : lastCall ? callLine(lastCall, deposits, todayK).text : 'Log one with "Log call"'} onClick={mode === 'page' ? () => setTab('promises') : undefined} />
      <StatCard label="Paid in total" icon={Banknote} value={rwf(standing.totalPaid)} spark={weekly} sub={[finesOwed ? `${rwf(finesOwed)} fines unpaid` : 'Last 8 weeks', standing.adjusted ? `${standing.adjusted > 0 ? '+' : '−'}${rwf(Math.abs(standing.adjusted))} adjusted` : ''].filter(Boolean).join(' · ')} />
    </StatGrid>
  );

  const calendar = (
    <Box title="Payment calendar" icon={LayoutGrid} right={<span className="text-caption text-fg-muted">Last 13 weeks</span>}>
      <Heatmap cells={cells} legend={[
        { state: 'paid', label: 'Paid for', color: DAY_COLOR.paid }, { state: 'unpaid', label: 'Unpaid', color: DAY_COLOR.unpaid },
        { state: 'paused', label: 'Day off', color: DAY_COLOR.paused }, { state: 'rest', label: 'Rest day', color: DAY_COLOR.rest },
      ]} />
    </Box>
  );

  const header = (
    <PageHeader
      avatar={<span className="w-11 h-11 rounded-full bg-accent/15 text-accent-fg flex items-center justify-center text-ui font-semibold shrink-0">{driver.full_name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}</span>}
      title={driver.full_name} labels={<>{status}{missingDoc && <button onClick={() => (mode === 'page' ? setTab('contract') : setAdding(missingDoc))}><Label tone="danger" icon={FileSignature}>{LEGAL_KIND[missingDoc].missing}</Label></button>}</>}
      meta={<>
        {car ? <EntityLink type="car" id={car.id} label={car.plate_number} /> : <span>No car</span>}
        {(driver.shift || driver.model !== 'one_shift') && <span>{driverTermsLabel(driver)}</span>}
        {driver.start_date && <span>since {formatDateLabelSafe(driver.start_date)}</span>}
      </>}
      actions={mode === 'page' && <>
        {canEdit && !isEnded && <button onClick={() => setLogging(true)} className="btn-primary"><Banknote size={14} /> Log payment</button>}
        {canCall && !isEnded && driver.start_date && <button onClick={() => setCalling('call')} className="btn-secondary"><PhoneCall size={14} /> Log call</button>}
        {canTake && !isEnded && taken && <button onClick={() => setCalling('return')} className="btn-secondary"><KeyRound size={14} /> Give car back</button>}
        {canPause && !isEnded && <button onClick={() => setPausing(true)} className="btn-secondary"><CalendarOff size={14} /> Days off</button>}
        {canAdjust && !isEnded && driver.start_date && <button onClick={() => setAdjusting(true)} className="btn-secondary"><SlidersHorizontal size={14} /> Adjust</button>}
        {canEdit && <button onClick={() => setEditing(true)} className="btn-secondary"><Pencil size={14} /> Edit</button>}
        {canChangeModel && !isEnded && driver.vehicle_id && driver.start_date && <button onClick={() => setShifting(true)} className="btn-secondary"><SunMoon size={14} /> Change model</button>}
        {canEdit && !isEnded && <button onClick={() => setEnding(true)} className="btn-danger"><UserX size={14} /> End contract</button>}
        {canEdit && isEnded && <button onClick={() => setRenewing(true)} className="btn-primary"><RotateCcw size={14} /> Renew contract</button>}
      </>}
    />
  );

  const drawers = <>
    {editing && <DriverDrawer driver={driver} startEditing vehicles={vehicles} drivers={drivers} driverDocuments={driverDocuments} canEdit={canEdit} onClose={() => setEditing(false)} onSaved={reload} />}
    {logging && <LogDepositDrawer driver={driver} deposits={deposits} onClose={() => setLogging(false)} onSaved={reload} />}
    {pausing && <PauseDrawer driver={driver} drivers={drivers} onClose={() => setPausing(false)} onSaved={() => { setPausing(false); reload(); }} />}
    {ending && <EndContractDrawer driver={driver} deposits={deposits} fines={fines} finePayments={finePayments} onClose={() => setEnding(false)} onSaved={reload} />}
    {shifting && <ChangeModelDrawer driver={driver} drivers={drivers} deposits={deposits} onClose={() => setShifting(false)} onSaved={() => { reload(); legal.reload(); }} />}
    {calling && <LogCallDrawer driver={driver} owes={standing.owes} mode={calling} canTake={canTake} onClose={() => setCalling(null)} onSaved={reloadCalls} />}
    {adjusting && <AdjustBalanceModal driver={driver} deposits={deps} onClose={() => setAdjusting(false)} onSaved={reload} />}
    {adding && <AddLegalDocModal kind={adding} driverId={driver.id} name={driver.full_name} onClose={() => setAdding(null)} onSaved={legal.reload} />}
    {renewing && <RenewContractDrawer driver={driver} drivers={drivers} vehicles={vehicles} deposits={deposits} contractEvents={contractEvents} onClose={() => setRenewing(false)} onSaved={reload} />}
  </>;

  if (mode === 'peek') {
    return (
      <div className="p-4 space-y-4">
        {header}
        {stats}
        {calendar}
        <Box title="Latest" icon={History}><Timeline items={timeline} /></Box>
        {side}
        {drawers}
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {header}
      <UnderlineTabs value={tab} onChange={setTab} tabs={[
        { key: 'overview', label: 'Overview', icon: LayoutGrid },
        { key: 'money', label: 'Payments & contract', icon: Wallet, count: deps.length },
        ...(showMoney ? [{ key: 'promises' as Tab, label: 'Calls & promises', icon: PhoneCall, count: myCalls.length }] : []),
        { key: 'contract', label: 'Contract papers', icon: FileSignature, count: missingDoc ? 1 : myLegal.length, tone: missingDoc ? 'danger' : undefined },
        { key: 'cases', label: 'Calls & cases', icon: FileText },
        { key: 'documents', label: 'Documents', icon: Car, count: driverDocuments.filter((d) => d.driver_id === id).length },
      ]} />
      {tab === 'overview' && (
        <ObjectLayout side={side} main={<>
          {stats}
          {calendar}
          <Box title="Activity" icon={History}><Timeline items={timeline} /></Box>
        </>} />
      )}
      {tab === 'money' && (
        <DriverProfilePage embedded driver={driver} drivers={drivers} deposits={deposits} fines={fines} finePayments={finePayments} contractEvents={contractEvents} vehicles={vehicles}
          canEdit={canEdit} onBack={() => setTab('overview')} onEdit={() => setEditing(true)} reload={reload} />
      )}
      {tab === 'promises' && (
        <Box title="Calls, promises and the car" icon={PhoneCall} right={canCall && !isEnded ? <button onClick={() => setCalling('call')} className="btn-secondary h-8"><PhoneCall size={13} /> Log call</button> : null}>
          {myCalls.length === 0 ? <p className="text-body text-fg-muted">No call recorded yet. Every call about money goes here: what they said, what they promised and by when, and if the car was taken back.</p> : (
            <ul className="divide-y divide-line-muted">
              {myCalls.map((c) => {
                const line = callLine(c, deposits, todayK);
                const st = promiseState(c, deposits);
                return (
                  <li key={c.id} className="py-2.5 flex items-start gap-3">
                    <span className="text-caption text-fg-muted tabular-nums w-28 shrink-0">{callDay(c.happened_at)} · {callTime(c.happened_at)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-body font-medium flex items-center gap-2 flex-wrap">{OUTCOME_LABEL[c.outcome]}
                        {st && <Label tone={st === 'kept' ? 'success' : st === 'broken' ? 'danger' : 'attention'}>{st === 'kept' ? 'Kept' : st === 'broken' ? 'Broken' : 'Waiting'}</Label>}</p>
                      <p className={`text-caption ${toneClass(line.tone)}`}>{line.text}</p>
                      {c.note && (c.outcome === 'promised' || c.outcome === 'car_taken' || c.outcome === 'car_returned') && <p className="text-caption text-fg-muted">“{c.note}”</p>}
                      {c.owed_at_call ? <p className="text-micro text-fg-subtle">Owed {rwf(c.owed_at_call)} at the time</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Box>
      )}
      {tab === 'promises' && (
        <Box title="The Call Center's other calls to this driver" icon={PhoneCall} className="mt-4">
          <DriverCallLog driverId={id} only="call_center" limit={15} />
        </Box>
      )}
      {tab === 'contract' && (
        <Box title="Contract papers" icon={FileSignature}>
          <LegalDocsBox docs={myLegal} missing={missingDoc} canAdd={canEdit} onAdd={setAdding}
            addKinds={isEnded ? ['driver_termination_letter', 'driver_contract'] : ['driver_contract', 'driver_contract_amendment']} />
        </Box>
      )}
      {tab === 'cases' && <Box title="Calls and cases about this driver" icon={FileText}><DriverCasesList driverId={id} /></Box>}
      {tab === 'documents' && <Box title="Documents" icon={Car}><DriverDocumentsSection driverId={id} documents={driverDocuments.filter((d) => d.driver_id === id)} canEdit={canEdit} onSaved={reload} /></Box>}
      {drawers}
    </div>
  );
}
