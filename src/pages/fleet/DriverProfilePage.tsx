import DriverCasesList from '../../components/callTickets/DriverCasesList';
import { useState } from 'react';
import {
  ArrowLeft, Pencil, Flag, Phone, Mail, Car, CalendarDays, Clock, BedDouble,
  Wallet, Receipt, TrendingUp, Smartphone, Landmark, ShieldCheck, ShieldAlert,
  UserX, UserCheck, History,
} from 'lucide-react';
import { Driver, DriverDeposit, DriverFine, DriverFinePayment, DriverContractEvent, Vehicle } from '../../lib/supabase';
import {
  STAGES, effectiveStage, REST_DAYS, DEPOSIT_TIER_STYLE, depositRemainingColor, formatDateLabelSafe,
  computeDepositStanding, depositStandingTier, depositStandingLabel, depositPeriodLabel, paidThroughDate, formatRwf, SUNDAY_RULE_START,
  fineAmountPaid, fineStatus, FINE_STATUS_STYLE, fineStatusLabel, canSeeDriverPayments, canRecordPause, canReviewPause, PAUSE_REASON_LABEL,
  CONTRACT_END_DECIDED_BY, CONTRACT_CAN_RETURN, dailyRateOn, shiftLabel, driverShiftShort, nextPaymentText, modelOf, CONTRACT_EVENT_LABEL } from '../../lib/fleet';
import { useAuth } from '../../lib/auth';
import FlagToITDrawer from '../../components/FlagToITDrawer';
import LogDepositDrawer from '../../components/fleet/LogDepositDrawer';
import EndContractDrawer from '../../components/fleet/EndContractDrawer';
import RenewContractDrawer from '../../components/fleet/RenewContractDrawer';
import PauseDrawer from '../../components/fleet/PauseDrawer';
import PauseList, { isPausedOn } from '../../components/fleet/PauseList';
import { useDuties } from '../../lib/callTickets';
import { supabase } from '../../lib/supabase';
import { useEffect } from 'react';
import { kigaliToday as kTodayFast } from '../../lib/kigali';

export default function DriverProfilePage({
  driver,
  drivers,
  deposits,
  fines,
  finePayments,
  contractEvents,
  canEdit,
  onBack,
  onEdit,
  reload,
  embedded = false,
  vehicles = [],
}: {
  driver: Driver;
  drivers: Driver[];
  deposits: DriverDeposit[];
  fines: DriverFine[];
  finePayments: DriverFinePayment[];
  contractEvents: DriverContractEvent[];
  canEdit: boolean;
  onBack: () => void;
  onEdit: () => void;
  reload: () => void;
  // Inside the Kivu OS driver page: no back button or identity card (the page header has them).
  embedded?: boolean;
  vehicles?: Vehicle[];
}) {
  const [flagOpen, setFlagOpen] = useState(false);
  const [loggingDeposit, setLoggingDeposit] = useState(false);
  const { profile } = useAuth();
  const showMoney = canSeeDriverPayments(profile);
  const duties = useDuties();
  const [pausing, setPausing] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!showMoney) return;
    supabase.from('profiles').select('id, full_name').then(({ data }) => setNames(Object.fromEntries(((data as { id: string; full_name: string }[]) ?? []).map((x) => [x.id, x.full_name.trim()]))));
  }, [showMoney]);
  const canPause = canRecordPause(profile, duties);
  const canReviewPauses = canReviewPause(profile);
  const pausedNow = (driver.pauses ?? []).find((p) => isPausedOn(p, kTodayFast()));
  const [endContractOpen, setEndContractOpen] = useState(false);
  const [reactivateOpen, setReactivateOpen] = useState(false);

  const stageMeta = STAGES.find((s) => s.key === effectiveStage(driver));
  const restDayLabel = driver.rest_day ? REST_DAYS.find((d) => d.key === driver.rest_day)?.label : null;

  const driverDeposits = deposits.filter((dep) => dep.driver_id === driver.id).sort((a, b) => b.paid_date.localeCompare(a.paid_date));
  const isEnded = driver.contract_status === 'ended';
  const standing = computeDepositStanding(driver, driverDeposits);
  const tier = depositStandingTier(standing);
  const tierStyle = DEPOSIT_TIER_STYLE[tier];
  const totalDepositCount = driverDeposits.length + (driver.initial_deposit_paid ? 1 : 0);
  // MD, 23 Nov 2026: each day paid before it's driven; their usual pay day if set.
  const payRuleText = standing.dailyRule
    ? `Pays for the next day${driver.payment_day ? ` · usually on ${driver.payment_day[0].toUpperCase()}${driver.payment_day.slice(1)}` : ''}`
    : 'Pays every Sunday';
  const scoredWeeks = standing.onTimeWeeks + standing.lateWeeks;
  const onTimeRate = scoredWeeks > 0 ? Math.round((standing.onTimeWeeks / scoredWeeks) * 100) : null;

  // Each payment shows how far the running total reaches after it, so
  // the list reads as "this payment carried them through X".
  const paidThroughAfter = new Map<string, string | null>();
  if (driver.start_date) {
    // Only this contract's money counts (a renewed contract starts again), at the driver's own rate.
    const rate = (day: string) => dailyRateOn(driver, day);
    let cumulative = Number(driver.opening_credit ?? 0) + (driver.initial_deposit_paid ? (driver.initial_deposit_amount ?? 0) : 0);
    paidThroughAfter.set('initial', cumulative > 0 ? paidThroughDate(driver.start_date, driver.rest_day, cumulative, driver.pauses, rate) : null);
    for (const dep of [...driverDeposits].filter((d) => !driver.payments_from || d.paid_date >= driver.payments_from).sort((a, b) => a.paid_date.localeCompare(b.paid_date) || a.created_at.localeCompare(b.created_at))) {
      cumulative += dep.amount;
      paidThroughAfter.set(dep.id, paidThroughDate(driver.start_date, driver.rest_day, cumulative, driver.pauses, rate));
    }
  }

  const driverFines = fines.filter((f) => f.driver_id === driver.id).sort((a, b) => b.fine_date.localeCompare(a.fine_date));
  const totalFined = driverFines.reduce((sum, f) => sum + f.amount, 0);
  const totalFinesPaid = driverFines.reduce((sum, f) => sum + fineAmountPaid(f.id, finePayments), 0);
  const outstandingFines = Math.max(totalFined - totalFinesPaid, 0);

  const driverContractEvents = contractEvents.filter((e) => e.driver_id === driver.id).sort((a, b) => b.event_date.localeCompare(a.event_date));
  const lastEndedEvent = driverContractEvents.find((e) => e.event_type === 'ended');
  const replacedDriver = driver.replaced_driver_id ? drivers.find((d) => d.id === driver.replaced_driver_id) ?? null : null;
  const replacedByDriver = drivers.find((d) => d.replaced_driver_id === driver.id) ?? null;

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {embedded ? <span /> : (
          <button onClick={onBack} className="btn-ghost flex items-center gap-1.5">
            <ArrowLeft size={14} /> Back to Pipeline
          </button>
        )}
        <div className="flex items-center gap-2">
          {canEdit && (
            <button onClick={() => setFlagOpen(true)} className="btn-ghost text-fg-muted flex items-center gap-1.5">
              <Flag size={13} /> Flag to IT
            </button>
          )}
          {canEdit && (
            isEnded ? (
              <button onClick={() => setReactivateOpen(true)} className="btn-primary flex items-center gap-1.5">
                <UserCheck size={13} /> Renew contract
              </button>
            ) : (
              <button onClick={() => setEndContractOpen(true)} className="btn-ghost text-red-500 flex items-center gap-1.5">
                <UserX size={13} /> End Contract
              </button>
            )
          )}
          {canEdit && (
            <button onClick={onEdit} className="btn-primary flex items-center gap-1.5">
              <Pencil size={13} /> Edit
            </button>
          )}
        </div>
      </div>

      {isEnded && (
        <div className="card p-4 border border-red-200 dark:border-red-500/20 bg-red-50/50 dark:bg-red-500/5">
          <p className="text-caption font-semibold uppercase tracking-wide text-red-600 dark:text-red-400 flex items-center gap-1.5 mb-1">
            <UserX size={12} /> Contract Ended
          </p>
          {lastEndedEvent ? (
            <p className="text-small text-fg-muted ">
              On <span className="font-medium">{formatDateLabelSafe(lastEndedEvent.event_date)}</span> · {lastEndedEvent.reason}
              {lastEndedEvent.details && <span className="text-fg-subtle"> — {lastEndedEvent.details}</span>}
            </p>
          ) : (
            <p className="text-small text-fg-muted ">No details on file.</p>
          )}
        </div>
      )}

      {!embedded && <div className="card p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
          <div>
            <h2 className="text-lg font-semibold">{driver.full_name}</h2>
            <p className="text-caption text-fg-subtle mt-0.5">{driver.phone}</p>
            {replacedDriver && (
              <p className="text-micro text-indigo-500 dark:text-indigo-300 mt-1">Replacing {replacedDriver.full_name}</p>
            )}
            {replacedByDriver && (
              <p className="text-micro text-indigo-500 dark:text-indigo-300 mt-1">Replaced by {replacedByDriver.full_name}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {stageMeta && (
              <span className="text-micro font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: `${stageMeta.color}20`, color: stageMeta.color }}>
                {stageMeta.label}
              </span>
            )}
            {driver.vehicle ? (
              <span className="inline-flex items-center gap-1 text-micro font-medium text-brand-600 dark:text-brand-300 bg-brand/10 px-2 py-0.5 rounded-full">
                <Car size={10} /> {driver.vehicle.plate_number}
                {driver.shift && <span>· {driverShiftShort(driver, true)}</span>}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-micro font-medium text-fg-muted bg-inset px-2 py-0.5 rounded-full">
                <Car size={10} /> No vehicle assigned
              </span>
            )}
            {restDayLabel ? (
              <span className="inline-flex items-center gap-1 text-micro font-medium text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/10 px-2 py-0.5 rounded-full">
                <BedDouble size={10} /> Rests on {restDayLabel}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-micro font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 px-2 py-0.5 rounded-full">
                <BedDouble size={10} /> No rest day set
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="card p-2.5 bg-inset ">
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1 flex items-center gap-1"><Phone size={10} /> Phone</p>
            <p className="text-small font-medium">{driver.phone}</p>
          </div>
          <div className="card p-2.5 bg-inset ">
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1 flex items-center gap-1"><Mail size={10} /> Email</p>
            <p className="text-small font-medium truncate">{driver.email || <span className="text-fg-subtle font-normal">Not provided</span>}</p>
          </div>
          <div className="card p-2.5 bg-inset ">
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1 flex items-center gap-1"><CalendarDays size={10} /> Start Date</p>
            <p className="text-small font-medium">
              {driver.start_date ? formatDateLabelSafe(driver.start_date) : <span className="text-fg-subtle font-normal">Not set</span>}
            </p>
            {driver.start_date && showMoney && <p className="text-micro text-brand-600 dark:text-brand-300 mt-0.5">{payRuleText}</p>}
          </div>
          {showMoney && (
          <div className="card p-2.5 bg-inset ">
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1 flex items-center gap-1"><Clock size={10} /> Initial Deposit</p>
            <p className="text-small font-medium">
              {driver.initial_deposit_paid
                ? `${driver.initial_deposit_amount ? driver.initial_deposit_amount.toLocaleString() + ' RWF' : 'Paid'}${driver.initial_deposit_date ? ' · ' + formatDateLabelSafe(driver.initial_deposit_date) : ''}`
                : <span className="text-fg-subtle font-normal">Not paid</span>}
            </p>
          </div>
          )}
          {showMoney && Number(driver.collateral_amount ?? 0) > 0 && (
          <div className="card p-2.5 bg-inset ">
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1 flex items-center gap-1"><Clock size={10} /> Collateral</p>
            <p className="text-small font-medium">
              {Number(driver.collateral_amount).toLocaleString()} RWF{driver.collateral_date ? ` · ${formatDateLabelSafe(driver.collateral_date)}` : ''}
            </p>
            <p className="text-micro text-fg-muted mt-0.5">
              {driver.collateral_settled_on
                ? `Settled ${formatDateLabelSafe(driver.collateral_settled_on)}: ${Number(driver.collateral_returned ?? 0).toLocaleString()} RWF given back${Number(driver.collateral_kept ?? 0) > 0 ? `, ${Number(driver.collateral_kept).toLocaleString()} RWF kept (${driver.collateral_kept_reason || 'no reason given'})` : ''}`
                : 'Held — not counted as paying for days. Given back at the end if nothing is owed.'}
            </p>
          </div>
          )}
        </div>

        {driver.notes && (
          <div className="mt-3">
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1.5">Notes</p>
            <p className="text-small leading-relaxed whitespace-pre-wrap">{driver.notes}</p>
          </div>
        )}
      </div>}

      {showMoney && (<>
      {/* Reliability */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="card p-4">
          <div className="flex items-center gap-1.5 mb-2">
            <div className="w-6 h-6 rounded-lg bg-brand/10 flex items-center justify-center shrink-0"><TrendingUp size={12} className="text-brand-600 dark:text-brand-300" /></div>
            <p className="stat-label">On-Time Weeks</p>
          </div>
          <p className="text-2xl font-bold leading-none">
            {onTimeRate === null ? '—' : `${onTimeRate}%`}
          </p>
          <p className="text-micro text-fg-subtle mt-1.5">
            {scoredWeeks === 0
              ? `Counted from ${formatDateLabelSafe(SUNDAY_RULE_START)}`
              : `${standing.onTimeWeeks} on time · ${standing.lateWeeks} late · ${standing.score} points`}
          </p>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 mb-2">
            <div className="w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 flex items-center justify-center shrink-0"><Wallet size={12} className="text-emerald-600 dark:text-emerald-300" /></div>
            <p className="stat-label">Total Deposited</p>
          </div>
          <p className="text-2xl font-bold leading-none">{standing.totalPaid.toLocaleString()}</p>
          <p className="text-micro text-fg-subtle mt-1.5">RWF across {totalDepositCount} deposit{totalDepositCount === 1 ? '' : 's'}{driver.initial_deposit_paid ? ' (incl. initial)' : ''}</p>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 mb-2">
            <div className="w-6 h-6 rounded-lg bg-red-50 dark:bg-red-500/10 flex items-center justify-center shrink-0"><Receipt size={12} className="text-red-600 dark:text-red-300" /></div>
            <p className="stat-label">Outstanding Fines</p>
          </div>
          <p className="text-2xl font-bold leading-none">{outstandingFines.toLocaleString()}</p>
          <p className="text-micro text-fg-subtle mt-1.5">RWF of {totalFined.toLocaleString()} total across {driverFines.length} fine{driverFines.length === 1 ? '' : 's'}</p>
        </div>
      </div>

      </>)}

      {/* Weekly history - Monday-Sunday weeks from the switch-over on. A
          week counts as done only once every working day up to its Sunday
          is paid for; lost days are working days spent uncleared. */}
      {!isEnded && showMoney && (
        <div className="card p-4">
          <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle mb-2.5 flex items-center gap-1.5"><CalendarDays size={13} /> Weekly Deposits</p>
          {standing.periods.length === 0 ? (
            <p className="text-caption text-fg-subtle">
              {!driver.start_date
                ? 'No start date set yet.'
                : `Weekly tracking starts ${formatDateLabelSafe(SUNDAY_RULE_START)} — first payment due Sunday ${standing.nextDueDate ? formatDateLabelSafe(standing.nextDueDate) : ''}.`}
            </p>
          ) : (
            <div className="space-y-1.5">
              {[...standing.periods].reverse().map((p) => {
                const style = p.state === 'open' ? DEPOSIT_TIER_STYLE.red : p.state === 'late' ? DEPOSIT_TIER_STYLE.yellow : DEPOSIT_TIER_STYLE.green;
                return (
                  <div key={p.start} className="flex items-center justify-between gap-2 text-caption py-1.5 border-b border-line-muted last:border-0">
                    <span className="text-fg-muted ">
                      {p.isStartSegment ? 'First days' : 'Week of'} {formatDateLabelSafe(p.start)} – {formatDateLabelSafe(p.end)}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 text-micro font-medium px-2 py-0.5 rounded-full ${style.badge}`}>
                      {depositPeriodLabel(p)}{p.clearedDate ? ` · ${formatDateLabelSafe(p.clearedDate)}` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="card p-4">
        <DriverCasesList driverId={driver.id} />
      </div>

      {showMoney && (<>
      {/* Deposits */}
      <div className="card p-4">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle flex items-center gap-1.5"><Wallet size={13} /> Deposits</p>
            {!isEnded && driver.start_date && (
              <span className="inline-flex items-center gap-1 text-micro font-medium text-brand-600 dark:text-brand-300 bg-brand/10 px-2 py-0.5 rounded-full">
                {payRuleText}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isEnded ? (
              <span className="inline-flex items-center gap-1.5 text-micro font-bold px-2 py-0.5 rounded-full text-red-700 bg-red-100 dark:text-red-300 dark:bg-red-500/10">
                CONTRACT TERMINATED
              </span>
            ) : (
              <span className={`inline-flex items-center gap-1.5 text-micro font-medium px-2 py-0.5 rounded-full ${tierStyle.badge}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${tierStyle.dot}`} /> {depositStandingLabel(standing)}
              </span>
            )}
            {canEdit && !isEnded && (
              <button onClick={() => setLoggingDeposit(true)} className="btn-primary text-caption px-2.5 py-1.5">Log Deposit</button>
            )}
          </div>
        </div>
        {!isEnded && standing.hasStarted && (
          <div className="space-y-1 mb-2.5">
            {standing.owes > 0 && (
              <p className="text-caption font-semibold text-red-600 dark:text-red-400">
                Owes {formatRwf(standing.owes)} for days already worked
              </p>
            )}
            {standing.weekBehind > 0 && (
              <p className={`text-caption font-medium ${depositRemainingColor(tier)}`}>
                Behind {formatRwf(standing.weekBehind)} on this week{standing.ruleInForce ? ' — needs to be paid in full to be cleared to drive' : ''}
              </p>
            )}
            {(() => {
              const next = nextPaymentText(standing);
              return next && <p className={`text-caption font-medium ${next.tone === 'danger' ? 'text-red-600 dark:text-red-400' : next.tone === 'attention' ? 'text-amber-700 dark:text-amber-300' : next.tone === 'good' ? 'text-emerald-700 dark:text-emerald-300' : 'text-fg-muted'}`}>{next.text}</p>;
            })()}
            {standing.paidThrough && (
              <p className="text-micro text-fg-subtle">Paid through {formatDateLabelSafe(standing.paidThrough)}</p>
            )}
          </div>
        )}
        {totalDepositCount === 0 ? (
          <p className="text-caption text-fg-subtle">No deposits logged yet.</p>
        ) : (
          <div className="space-y-1.5">
            {driverDeposits.map((dep) => {
              const through = paidThroughAfter.get(dep.id);
              const statusLabel = through ? `Through ${formatDateLabelSafe(through)}` : 'Partial';
              const statusClass = 'text-fg-muted ';
              return (
                <div key={dep.id} className="flex items-center justify-between gap-2 text-caption py-1.5 border-b border-line-muted last:border-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-fg-muted shrink-0">{formatDateLabelSafe(dep.paid_date)}</span>
                    <span className="inline-flex items-center gap-1 text-fg-subtle shrink-0">
                      {dep.payment_method === 'momo' ? <Smartphone size={10} /> : <Landmark size={10} />}
                      {dep.payment_method === 'momo' ? 'MoMo' : dep.bank_name}
                    </span>
                    {dep.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 text-micro font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 rounded-full shrink-0">
                        <ShieldAlert size={9} /> Awaiting Administration
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-micro font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-1.5 py-0.5 rounded-full shrink-0">
                        <ShieldCheck size={9} /> Confirmed
                      </span>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-medium">{dep.amount.toLocaleString()} RWF</p>
                    <p className={`text-micro ${statusClass}`}>{statusLabel}</p>
                  </div>
                </div>
              );
            })}
            {driver.initial_deposit_paid && driver.initial_deposit_date && (() => {
              const initialThrough = paidThroughAfter.get('initial');
              const initialStatusLabel = initialThrough ? `Through ${formatDateLabelSafe(initialThrough)}` : 'Partial';
              const initialStatusClass = 'text-fg-muted ';
              return (
                <div className="flex items-center justify-between gap-2 text-caption py-1.5 border-b border-line-muted last:border-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-fg-muted shrink-0">{formatDateLabelSafe(driver.initial_deposit_date)}</span>
                    <span className="inline-flex items-center gap-1 text-micro font-medium text-fg-muted bg-inset px-1.5 py-0.5 rounded-full shrink-0">
                      Initial deposit
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-medium">{(driver.initial_deposit_amount ?? 0).toLocaleString()} RWF</p>
                    <p className={`text-micro ${initialStatusClass}`}>{initialStatusLabel}</p>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Fines */}
      <div className="card p-4">
        <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle mb-2.5 flex items-center gap-1.5"><Receipt size={13} /> Fines</p>
        {driverFines.length === 0 ? (
          <p className="text-caption text-fg-subtle">No fine.</p>
        ) : (
          <div className="space-y-2">
            {driverFines.map((f) => {
              const amountPaid = fineAmountPaid(f.id, finePayments);
              const status = fineStatus(f.amount, amountPaid);
              const statusStyle = FINE_STATUS_STYLE[status];
              return (
                <div key={f.id} className="py-1.5 border-b border-line-muted last:border-0">
                  <div className="flex items-center justify-between gap-2 text-caption">
                    <div className="min-w-0">
                      <p className="text-fg-muted ">{formatDateLabelSafe(f.fine_date)}</p>
                      {f.reason && <p className="text-fg-subtle truncate">{f.reason}</p>}
                    </div>
                    <span className="font-medium shrink-0">{f.amount.toLocaleString()} RWF</span>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 text-micro font-medium px-2 py-0.5 rounded-full mt-1 ${statusStyle.badge}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} /> {fineStatusLabel(status, f.amount, amountPaid)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      </>)}

      {/* Days off (paused days don't count) */}
      {showMoney && (
        <div className="card p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle">
              Days off{pausedNow && <span className="ml-2 normal-case tracking-normal text-caption font-semibold text-amber-700 dark:text-amber-300">Paused now — {PAUSE_REASON_LABEL[pausedNow.reason].toLowerCase()}</span>}
            </p>
            {canPause && driver.contract_status !== 'ended' && (
              <button onClick={() => setPausing(true)} className="btn-ghost text-caption border border-line ">Pause days</button>
            )}
          </div>
          <p className="text-caption text-fg-muted">Sick, car in the garage… Paused days cost nothing and the driver isn't chased. Administration or Finance approves each pause.</p>
          <PauseList pauses={driver.pauses ?? []} drivers={drivers} names={names} canRecord={canPause} canReview={canReviewPauses} showDriver={false} onChanged={reload} />
        </div>
      )}
      {pausing && <PauseDrawer driver={driver} drivers={drivers} onClose={() => setPausing(false)} onSaved={() => { setPausing(false); reload(); }} />}

      {/* Contract History */}
      {driverContractEvents.length > 0 && (
        <div className="card p-4">
          <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle mb-2.5 flex items-center gap-1.5"><History size={13} /> Contract History</p>
          <div className="space-y-2">
            {driverContractEvents.map((e) => (
              <div key={e.id} className="py-1.5 border-b border-line-muted last:border-0">
                <div className="flex items-center justify-between gap-2 text-caption">
                  <span className={`inline-flex items-center gap-1.5 text-micro font-medium px-2 py-0.5 rounded-full ${e.event_type === 'ended' ? 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10' : 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10'}`}>
                    {e.event_type === 'ended' ? <UserX size={10} /> : <UserCheck size={10} />}
                    {CONTRACT_EVENT_LABEL[e.event_type] ?? e.event_type}
                  </span>
                  <span className="text-fg-subtle shrink-0">{formatDateLabelSafe(e.event_date)}</span>
                </div>
                <p className="text-caption text-fg-muted mt-1">{e.reason}</p>
                <ContractEventFacts meta={e.meta} type={e.event_type} />
                {e.details && <p className="text-caption text-fg-subtle mt-0.5">{e.details}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {flagOpen && (
        <FlagToITDrawer
          entityType="driver"
          entityId={driver.id}
          entityLabel={`Driver: ${driver.full_name}`}
          onClose={() => setFlagOpen(false)}
        />
      )}

      {loggingDeposit && (
        <LogDepositDrawer
          driver={driver}
          deposits={driverDeposits}
          onClose={() => setLoggingDeposit(false)}
          onSaved={reload}
        />
      )}

      {endContractOpen && (
        <EndContractDrawer
          driver={driver}
          deposits={deposits}
          fines={fines}
          finePayments={finePayments}
          onClose={() => setEndContractOpen(false)}
          onSaved={reload}
        />
      )}

      {reactivateOpen && (
        <RenewContractDrawer
          driver={driver}
          drivers={drivers}
          vehicles={vehicles}
          deposits={deposits}
          contractEvents={contractEvents}
          onClose={() => setReactivateOpen(false)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

// The structured part of a contract event: who decided, money at the end,
// or what the renewal set up.
function ContractEventFacts({ meta, type }: { meta?: Record<string, unknown> | null; type: string }) {
  if (!meta) return null;
  const m = meta as Record<string, string | number | string[] | null | undefined>;
  const items: string[] = [];
  if (type === 'ended') {
    const by = CONTRACT_END_DECIDED_BY.find((d) => d.key === m.decided_by)?.label;
    const back = CONTRACT_CAN_RETURN.find((c) => c.key === m.can_return)?.label;
    if (by) items.push(by);
    if (back) items.push(`Come back: ${back.toLowerCase()}`);
    if (Number(m.owed) > 0) items.push(`Owed ${formatRwf(Number(m.owed))}`);
    if (Number(m.credit) > 0) items.push(`${formatRwf(Number(m.credit))} paid ahead`);
    if (Number(m.fines_unpaid) > 0) items.push(`Unpaid fines ${formatRwf(Number(m.fines_unpaid))}`);
  }
  if (type === 'model_changed' || type === 'shift_changed') {
    const from = modelOf(String(m.from_model ?? ''))?.label, to = modelOf(String(m.to_model ?? ''))?.label;
    if (from && to && from !== to) items.push(`${from} → ${to}`);
    if (m.to_shift === 'day' || m.to_shift === 'night') items.push(shiftLabel(String(m.to_shift), true));
    if (Number(m.weekly) > 0) items.push(`${formatRwf(Number(m.weekly))} a week`);
    if ('salary' in m) items.push(m.salary ? `Salary ${formatRwf(Number(m.salary))}` : 'No salary');
    if ('rest_day' in m) items.push(m.rest_day ? `Rest day ${String(m.rest_day)}` : 'No rest day');
  }
  if (type === 'renewed') {
    if (m.model) items.push(modelOf(String(m.model))?.label ?? String(m.model));
    if (m.shift && m.model !== 'solo_car') items.push(shiftLabel(String(m.shift), true));
    if (Number(m.first_payment) > 0) items.push(`First payment ${formatRwf(Number(m.first_payment))}`);
    if (Number(m.opening_credit) > 0) items.push(`Credit carried ${formatRwf(Number(m.opening_credit))}`);
    if (m.agreed_next_payment) items.push(`Next payment agreed for ${formatDateLabelSafe(String(m.agreed_next_payment))}`);
    if (Array.isArray(m.changes) && m.changes.length) items.push(`Changed: ${m.changes.join(', ')}`);
  }
  if (!items.length) return null;
  return <p className="text-caption text-fg-subtle mt-0.5">{items.join(' · ')}</p>;
}
