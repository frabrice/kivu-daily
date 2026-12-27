import { useState } from 'react';
import { useAct } from '../../lib/rooms';

/** Yes, or no with what to change. */
export function Decide({ fn, id, yes = 'Yes', no = 'Ask for a change', why = 'What must change?', onDone }: { fn: 'decide_studio' | 'decide_filming'; id: string; yes?: string; no?: string; why?: string; onDone?: (yes: boolean) => void }) {
  const { busy, error, act } = useAct(['studio']);
  const [note, setNote] = useState<string | null>(null);
  const say = async (y: boolean) => { if ((await act(fn, { p_id: id, p_yes: y, p_note: note?.trim() || null })).ok) onDone?.(y); };
  return (
    <div>
      {note === null ? <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className="btn-primary min-h-[48px] px-6 text-[16px]" onClick={() => void say(true)}>{busy ? 'Saving' : yes}</button><button type="button" disabled={busy} className="btn-secondary min-h-[48px] px-5 text-[16px]" onClick={() => setNote('')}>{no}</button></div>
        : <form className="space-y-3 max-w-[560px]" onSubmit={(e) => { e.preventDefault(); void say(false); }}>
          <label className="block font-medium">{why}<textarea autoFocus rows={3} maxLength={500} className="input resize-y mt-1.5 font-normal" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="flex gap-2"><button className="btn-primary min-h-[44px] px-5" disabled={busy || note.trim().length < 3}>{busy ? 'Saving' : 'Send it'}</button><button type="button" className="min-h-[44px] px-3 text-fg-muted hover:text-fg" onClick={() => setNote(null)}>Go back</button></div></form>}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </div>
  );
}
