import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { Lang, LANG, LANGS, useRefreshMessages } from '../../lib/messages';
import { Choice } from '../fleetMoney/parts';

/** One write: says what went wrong, reads everything again when it worked. */
export function useAct() {
  const refresh = useRefreshMessages();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async <T,>(key: string, fn: string, args: Record<string, unknown> = {}): Promise<{ ok: boolean; data: T | null }> => {
    setBusy(key); setError('');
    const { data, error: e } = await supabase.rpc(fn, args);
    if (e) setError(errorText(e, 'It was not saved. Check the connection and try again.')); else await refresh();
    setBusy('');
    return { ok: !e, data: (data ?? null) as T | null };
  };
  return { busy, error, setError, act };
}

export function Tabs<K extends string>({ items, value, onChange, label }: { items: [K, string][]; value: K; onChange: (k: K) => void; label: string }) {
  return <Choice label={label} items={items} value={value} onChange={onChange} />;
}

export type ThreeTexts = Record<Lang, string>;
/** The same text in up to three languages. One is enough. */
export function InThree({ value, onChange, rows = 4, max, under }: { value: ThreeTexts; onChange: (v: ThreeTexts) => void; rows?: number; max: number; under?: (t: string) => string }) {
  return (
    <div className="space-y-4">
      {LANGS.map((l) => (
        <label key={l} className="block"><span className="block font-medium mb-1.5">{LANG[l]}</span>
          <textarea className="input w-full" rows={rows} maxLength={max} lang={l} value={value[l]} onChange={(e) => onChange({ ...value, [l]: e.target.value })} />
          {under && value[l].trim() && <span className="block mt-1 text-[14px] text-fg-muted">{under(value[l])}</span>}
        </label>
      ))}
    </div>
  );
}
export const three = (x?: { rw: string | null; en: string | null; fr: string | null }): ThreeTexts => ({ rw: x?.rw ?? '', en: x?.en ?? '', fr: x?.fr ?? '' });

/** Yes, or send it back with a reason. */
export function Decide({ busy, onYes, onBack }: { busy: boolean; onYes: () => void; onBack: (note: string) => void }) {
  const [back, setBack] = useState<string | null>(null);
  if (back === null) return (
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className="btn-primary min-h-[44px] px-5" disabled={busy} onClick={onYes}>Approve</button>
      <button type="button" className="btn-secondary min-h-[44px] px-5" disabled={busy} onClick={() => setBack('')}>Send back</button>
    </div>
  );
  return (
    <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); onBack(back); }}>
      <input className="input flex-1 min-w-[220px]" autoFocus aria-label="What to change" placeholder="What to change" value={back} onChange={(e) => setBack(e.target.value)} />
      <button className="btn-primary min-h-[44px] px-5" disabled={busy || back.trim().length < 3}>Send back</button>
      <button type="button" className="btn-secondary min-h-[44px] px-4" onClick={() => setBack(null)}>Cancel</button>
    </form>
  );
}
