import { KeyboardEvent, ReactNode, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { parseAddresses } from '../../../supabase/functions/mail/lib';
import { Person, full, who } from '../../lib/mail';
import { Face } from './parts';

/** To / Cc / Bcc: each person is a chip, with colleagues and recent people suggested. */
export default function PeopleField({ label, start, known, autoFocus, onChange, right }: { label: string; start: string; known: Person[]; autoFocus?: boolean; onChange: (v: string) => void; right?: ReactNode }) {
  type Chip = Person & { bad?: boolean };
  const read = (v: string): Chip[] => { const r = parseAddresses(v); return [...r.ok, ...r.bad.map((b) => ({ name: '', address: b, bad: true }))]; };
  const [chips, setChips] = useState<Chip[]>(() => read(start));
  const [typed, setTyped] = useState('');
  const [focus, setFocus] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const tell = (c: Chip[], t: string) => onChange([...c.map((x) => (x.bad ? x.address : full(x))), t.trim()].filter(Boolean).join(', '));
  const put = (more: Chip[]) => { const c = [...chips, ...more.filter((m) => !chips.some((x) => x.address === m.address))]; setChips(c); setTyped(''); setAt(0); tell(c, ''); };
  const commit = () => { if (typed.trim()) put(read(typed)); };
  const found = useMemo(() => {
    const q = typed.trim().toLowerCase();
    return q ? known.filter((p) => !chips.some((c) => c.address === p.address) && `${p.name} ${p.address}`.toLowerCase().includes(q)).slice(0, 6) : [];
  }, [typed, known, chips]);
  const key = (e: KeyboardEvent) => {
    if (found.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); return; }
    if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === ',' || e.key === ';' || (e.key === 'Tab' && typed.trim())) {
      if (typed.trim()) { e.preventDefault(); if (found[at]) put([found[at]]); else commit(); } else if (e.key !== 'Tab') e.preventDefault();
    } else if (e.key === 'Backspace' && !typed && chips.length) { const c = chips.slice(0, -1); setChips(c); tell(c, ''); }
  };
  return (
    <div className="relative flex items-start gap-3 px-5 py-2 border-b border-line-muted" onClick={() => input.current?.focus()}>
      <span className="w-12 shrink-0 text-small text-fg-muted leading-7">{label}</span>
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
        {chips.map((c) => (
          <span key={c.address} title={c.address} className={`inline-flex items-center gap-1.5 h-7 max-w-full rounded-full text-small ${c.bad ? 'bg-danger-muted text-danger pl-3' : 'bg-inset pl-0.5'} pr-1`}>
            {!c.bad && <Face p={c} size={24} />}<span className="truncate">{who(c)}</span>
            <button type="button" aria-label={`Remove ${who(c)}`} className="p-0.5 rounded-full hover:bg-black/10" onClick={(e) => { e.stopPropagation(); const n = chips.filter((x) => x !== c); setChips(n); tell(n, typed); }}><X size={12} /></button>
          </span>))}
        <input ref={input} value={typed} autoFocus={autoFocus} aria-label={label} autoComplete="off" onChange={(e) => { setTyped(e.target.value); setAt(0); tell(chips, e.target.value); }} onKeyDown={key} onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); commit(); }}
          className="flex-1 min-w-[72px] h-7 bg-transparent text-body outline-none" />
      </div>
      {right}
      {focus && found.length > 0 && (
        <ul role="listbox" className="absolute left-16 right-5 top-full z-10 mt-1 p-1 rounded-xl bg-surface-3 border border-line shadow-overlay">
          {found.map((p, i) => <li key={p.address} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); put([p]); }} onMouseEnter={() => setAt(i)} className={`flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer ${i === at ? 'bg-hover' : ''}`}>
            <Face p={p} size={28} /><span className="min-w-0"><span className="block text-body font-medium truncate">{who(p)}</span>{p.name && <span className="block text-caption text-fg-muted truncate">{p.address}</span>}</span></li>)}
        </ul>)}
    </div>
  );
}
