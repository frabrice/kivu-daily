import { ReactNode, useId, useRef, useState } from 'react';
import { Camera, Check, Trash2 } from 'lucide-react';
import { openProof, PayAccount, uploadProof, usePayAccounts } from '../../lib/fleetMoney';

/** One field: its name above it, the help under it. */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div><label htmlFor={id} className="block font-medium mb-1.5">{label}</label>{children(id)}{hint && <p className="mt-1 text-[14px] text-fg-muted">{hint}</p>}</div>;
}

/** A row of choices, big enough for a thumb. */
export function Choice<K extends string>({ label, items, value, onChange }: { label: string; items: [K, string][]; value: K | ''; onChange: (k: K) => void }) {
  return (
    <fieldset>
      <legend className="font-medium mb-1.5">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map(([k, t]) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
            className={`min-h-[44px] px-4 rounded-[10px] border text-[15px] ${value === k ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`}>{t}</button>
        ))}
      </div>
    </fieldset>
  );
}

export const digits = (v: string) => v.replace(/\D/g, '');
export function Money({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <input id={id} inputMode="numeric" autoComplete="off" className="input pr-14 text-[18px] tabular-nums" value={value ? Number(value).toLocaleString('en-US') : ''} onChange={(e) => onChange(digits(e.target.value).slice(0, 10))} />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[14px] text-fg-muted">RWF</span>
    </div>
  );
}

/** Takes one photo or more; each is saved at once, so nothing is lost at the end. */
export function Photos({ label, hint, folder, value, onChange, max = 1, onBusy }: {
  label: string; hint?: ReactNode; folder: 'receipts' | 'owners' | 'handovers' | 'checks'; value: string[]; onChange: (paths: string[]) => void; max?: number; onBusy?: (b: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); onBusy?.(true); setError('');
    const saved = [...value];
    try { for (const f of [...files].slice(0, max - saved.length)) { saved.push(await uploadProof(folder, f)); onChange([...saved]); } } catch (e) { setError((e as Error).message); }
    setBusy(false); onBusy?.(false);
    if (ref.current) ref.current.value = '';
  };
  return (
    <div>
      <p className="font-medium mb-1.5">{label}</p>
      <div className="flex flex-wrap gap-2">
        {value.map((p, i) => (
          <span key={p} className="inline-flex items-center rounded-[10px] border border-line">
            <button type="button" className="min-h-[44px] pl-3 pr-2 inline-flex items-center gap-1.5 text-[15px] hover:underline" onClick={() => void openProof(p)}><Check size={16} className="text-success" /> {max === 1 ? 'Added, look at it' : `Photo ${i + 1}`}</button>
            <button type="button" className="h-11 w-10 grid place-items-center text-fg-muted hover:text-fg" aria-label={max === 1 ? 'Remove it' : `Remove photo ${i + 1}`} onClick={() => onChange(value.filter((x) => x !== p))}><Trash2 size={15} /></button>
          </span>
        ))}
        {value.length < max && <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="min-h-[44px] px-4 rounded-[10px] border border-dashed border-line-strong inline-flex items-center gap-2 text-[15px] hover:bg-hover disabled:opacity-60"><Camera size={17} /> {busy ? 'Saving the photo' : value.length ? 'Add another' : 'Take or choose a photo'}</button>}
        <input ref={ref} type="file" className="hidden" accept={max === 1 ? 'image/*,application/pdf' : 'image/*'} multiple={max > 1} onChange={(e) => void add(e.target.files)} aria-label={label} />
      </div>
      {hint && <p className="mt-1 text-[14px] text-fg-muted">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </div>
  );
}

const accountName = (a: PayAccount) => a.name + (a.bank_name && a.bank_name !== a.name ? ` (${a.bank_name})` : '');
export function AccountPick({ value, onChange, label = 'Paid from which account?' }: { value: string; onChange: (id: string) => void; label?: string }) {
  const q = usePayAccounts();
  if (q.isLoading) return <div className="h-20 skeleton rounded-[10px]" />;
  if (q.error) return <p role="alert" className="text-danger">The accounts could not be loaded. Close this and try again.</p>;
  return <Choice label={label} items={(q.data ?? []).map((a) => [a.id, accountName(a)])} value={value} onChange={onChange} />;
}

export function Save({ busy, disabled, error, children, missing }: { busy: boolean; disabled?: boolean; error: string; children: ReactNode; missing?: string }) {
  return (
    <div className="pt-2">
      {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
      <button type="submit" disabled={busy || disabled || !!missing} className="btn-primary w-full sm:w-auto min-h-[48px] px-6 text-[16px] disabled:opacity-50">{busy ? 'Saving' : children}</button>
      {missing && <p className="mt-2 text-[14px] text-fg-muted">{missing}</p>}
    </div>
  );
}
export const Loading = () => <div className="space-y-3 pt-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 skeleton rounded-[10px]" />)}</div>;
export const NotLoaded = () => <p role="alert" className="text-danger">This could not be loaded. Check the connection and reload.</p>;
