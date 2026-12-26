import { KeyboardEvent, useEffect, useRef, useState } from 'react';
import { DayCount } from '../../lib/tripsMotion';
import { kFormat } from '../../lib/kigali';

const name = (day: string, o: Intl.DateTimeFormatOptions) => kFormat(`${day}T12:00:00+02:00`, 'en-GB', o);
export const longDay = (day: string) => name(day, { weekday: 'long', day: 'numeric', month: 'long' });

/** One bar for each day. Choose a day and the whole page becomes that day. */
export default function DayRibbon({ days, chosen, onChoose }: { days: DayCount[]; chosen: string | null; onChoose: (day: string | null) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<string | null>(null);
  const most = Math.max(1, ...days.map((d) => d.all));
  useEffect(() => { if (row.current) row.current.scrollLeft = row.current.scrollWidth; }, [days.length]);
  const told = days.find((d) => d.day === (over ?? chosen)) ?? null;
  const step = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    const i = days.findIndex((d) => d.day === (chosen ?? days[days.length - 1].day));
    const next = days[Math.min(days.length - 1, Math.max(0, i + by))];
    onChoose(next.day);
    row.current?.querySelector<HTMLButtonElement>(`[data-day="${next.day}"]`)?.focus();
  };
  return (
    <section>
      <div className="mb-3 flex min-h-[28px] flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-[20px] font-semibold leading-snug">Every day</h2>
        <p className="text-[14px] text-fg-muted" aria-live="polite">
          {told ? <><b className="font-semibold text-fg">{longDay(told.day)}</b> · {told.all} trip{told.all === 1 ? '' : 's'}, {told.done} finished, {told.cancelled} cancelled</> : 'Choose a day to see only that day'}
          {chosen && <button type="button" className="link ml-3" onClick={() => onChoose(null)}>Show 30 days</button>}
        </p>
      </div>
      <div ref={row} role="group" aria-label="Days" onKeyDown={step} onMouseLeave={() => setOver(null)} className="overflow-x-auto pb-1">
        <div className="flex h-[132px] min-w-max gap-[3px] md:min-w-0">
          {days.map((d, i) => {
            const on = chosen === d.day, date = d.day.slice(8);
            const month = date === '01' || i === 0;
            return (
              <button key={d.day} type="button" data-day={d.day} aria-pressed={on} tabIndex={on || (!chosen && i === days.length - 1) ? 0 : -1}
                aria-label={`${longDay(d.day)}: ${d.all} trips, ${d.done} finished, ${d.cancelled} cancelled`}
                onClick={() => onChoose(on ? null : d.day)} onMouseEnter={() => setOver(d.day)} onFocus={() => setOver(d.day)} onBlur={() => setOver(null)}
                className={`group relative flex w-[11px] shrink-0 flex-col justify-end md:w-auto md:flex-1 md:shrink ${chosen && !on ? 'opacity-40 hover:opacity-100' : ''}`}>
                <span className="flex h-[104px] w-full flex-col justify-end gap-[2px] rounded-[4px] group-hover:bg-hover">
                  {d.cancelled > 0 && <span className="w-full rounded-t-[4px] bg-[#E0703A]" style={{ height: `${(d.cancelled / most) * 100}%` }} />}
                  {d.done + d.live > 0 && <span className={`w-full bg-[#1FA98A] ${d.cancelled ? '' : 'rounded-t-[4px]'}`} style={{ height: `${((d.done + d.live) / most) * 100}%` }} />}
                  {d.all === 0 && <span className="h-[2px] w-full bg-line-strong" />}
                </span>
                <span className="relative block h-[24px] w-full">{month && i < days.length - 3 && <span className="absolute left-0 top-1.5 whitespace-nowrap text-[12px] text-fg-muted">{name(d.day, { day: 'numeric', month: 'short' })}</span>}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-fg-muted">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#1FA98A]" />Finished or on the way</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#E0703A]" />Cancelled</span>
      </p>
    </section>
  );
}
