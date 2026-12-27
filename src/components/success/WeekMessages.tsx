import { useState } from 'react';
import { Choice, Loading, NotLoaded } from '../fleetMoney/parts';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useSuccessAct, useSuccessWeek } from '../../lib/success';
import { callName, Lang, stars, weekMessage, WeekRow } from '../../lib/successRules';
import { dayWord, hhmm, waTo, weekText } from '../../lib/transport';
import { thisWeek } from '../../lib/rota';
import { simpleButton, SimpleSection } from '../../ui/simple';

/** The message of the week to each driver: read it, change it if needed, send it from WhatsApp, then say it is sent. */
export default function WeekMessages() {
  const week = shiftDay(thisWeek(), -7);
  const q = useSuccessWeek(week, true);
  if (!q.data) return q.error ? <NotLoaded /> : <Loading />;
  const rows = q.data.drivers, may = rows.filter((r) => !r.kept_off || r.sent_at), off = rows.filter((r) => r.kept_off && !r.sent_at);
  const st = stars(rows), bestName = rows.find((r) => r.id === st.best)?.name;
  const sent = may.filter((r) => r.sent_at).length;
  return (
    <SimpleSection title={`Week ${weekText(week)}`} right={<span className="text-[15px] text-fg-muted">{sent} of {may.length} sent</span>}>
      <p className="text-fg-muted">Read each message first. Send it in your WhatsApp, then press “I sent it”.{off.length > 0 && ` ${off.length} driver${off.length === 1 ? ' is' : 's are'} kept off for payment and ${off.length === 1 ? 'gets' : 'get'} no message.`}</p>
      {may.length === 0 && <p className="py-4">No driver to write to this week.</p>}
      <ul className="divide-y divide-line border-b border-line">{may.map((r) => <Message key={r.id} r={r} week={week} busy={q.data!.busy} star={r.id === st.best ? 'best' : r.id === st.better ? 'better' : null} best={bestName ? callName(bestName) : null} />)}</ul>
    </SimpleSection>
  );
}

function Message({ r, week, busy: at, star, best }: { r: WeekRow; week: string; busy: number[]; star: 'best' | 'better' | null; best: string | null }) {
  const { busy, error, act } = useSuccessAct();
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<Lang>('rw');
  const [text, setText] = useState(() => r.body ?? weekMessage(r, at, star, best, 'rw'));
  const pick = (l: Lang) => { setLang(l); setText(weekMessage(r, at, star, best, l)); };
  const day = r.sent_at && kigaliDay(r.sent_at);
  return (
    <li className="py-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 items-center">
        <div className="min-w-0"><p><b>{r.name}</b>{star && <span className="text-success font-semibold"> {star === 'best' ? 'Best driver' : 'Most improved'}</span>}</p><p className="text-[15px] text-fg-muted">{Math.round(r.online / 60)} hours online, {r.trips} trip{r.trips === 1 ? '' : 's'}, {Math.round(r.fares).toLocaleString('en-US')} RWF from the app</p></div>
        <div className="flex flex-col items-end gap-1 text-right">{r.sent_at && <span className="text-[15px] text-success font-semibold">Sent {day === kigaliToday() ? hhmm(r.sent_at) : dayWord(day!)}</span>}<button type="button" className={r.sent_at || open ? 'min-h-[44px] link' : simpleButton} aria-expanded={open} aria-label={`${open ? 'Close' : 'Read'} the message to ${r.name}`} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Read'}</button></div>
      </div>
      {open && <div className="mt-3 space-y-4">
        {r.sent_at ? <p className="whitespace-pre-wrap rounded-[10px] bg-hover px-4 py-3">{r.body}</p> : <>
          <Choice label="Language" items={[['rw', 'Kinyarwanda'], ['fr', 'French'], ['en', 'English']]} value={lang} onChange={pick} />
          <label className="block"><span className="block font-medium mb-1.5">The message</span><textarea rows={14} className="input" value={text} onChange={(e) => setText(e.target.value)} /></label>
          {error && <p role="alert" className="text-danger">{error}</p>}
          <div className="flex flex-wrap gap-3">
            {r.phone ? <a className="btn-primary min-h-[48px] px-5 text-[16px]" href={waTo(r.phone, text)} target="_blank" rel="noreferrer">Open in WhatsApp</a> : <p className="text-danger">No phone number is written for this driver.</p>}
            <button type="button" className={simpleButton} disabled={!!busy || text.trim().length < 20} onClick={async () => { if (await act('w', 'week_message_sent', { p_week: week, p_driver: r.id, p_body: text })) setOpen(false); }}>{busy ? 'Saving' : 'I sent it'}</button>
          </div>
        </>}
      </div>}
    </li>
  );
}
