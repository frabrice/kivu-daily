import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { supabase } from '../../lib/supabase';
import { Ask, errorText } from '../../lib/checkIns';
import { simpleButton, SimpleSection } from '../../ui/simple';

const waited = (iso: string) => { const h = Math.floor((Date.now() - Date.parse(iso)) / 3600_000); return h < 1 ? 'just now' : h < 24 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.floor(h / 24)} day${h < 48 ? '' : 's'} ago`; };

/** What the team needs from Administration, how long it has waited, and the answer. */
export function AskBox({ asks, name }: { asks: Ask[]; name: (id: string) => string }) {
  const a = useAccess();
  const { profile } = useAuth();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) { setError(errorText(e, 'It was not sent. Try again.')); return false; }
    await qc.invalidateQueries({ queryKey: ['md-asks'] });
    return true;
  };
  const waiting = asks.filter((x) => !x.answered_at && (a.isMd || x.from_id === profile?.id));
  const lately = asks.filter((x) => x.answered_at && x.from_id === profile?.id && Date.now() - Date.parse(x.answered_at) < 7 * 86400_000).slice(0, 3);
  if (a.isMd && !waiting.length) return null;
  return (
    <SimpleSection title={a.isMd ? 'What they need from you' : 'What I need from Administration'}>
      <ul className="divide-y divide-line border-b border-line empty:hidden">
        {waiting.map((x) => (
          <li key={x.id} className="py-4">
            <p className="font-medium whitespace-pre-wrap">{x.text}</p><p className="text-[14px] text-fg-muted">{a.isMd ? `${name(x.from_id)} asked ${waited(x.created_at)}` : `Asked ${waited(x.created_at)}, waiting for an answer`}</p>
            {a.isMd && <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run('answer_ask', { p_id: x.id, p_answer: answers[x.id] ?? '' }); }}>
              <input className="input flex-1 min-w-[220px]" aria-label={`Answer ${name(x.from_id)}`} placeholder="Your answer" value={answers[x.id] ?? ''} onChange={(e) => setAnswers((o) => ({ ...o, [x.id]: e.target.value }))} />
              <button className={simpleButton} disabled={busy || (answers[x.id] ?? '').trim().length < 2}>Answer</button></form>}
          </li>
        ))}
        {!a.isMd && lately.map((x) => <li key={x.id} className="py-4"><p className="text-fg-muted">{x.text}</p><p className="mt-1 font-medium">Administration: {x.answer}</p></li>)}
      </ul>
      {!a.isMd && <form className="mt-3 flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run('ask_administration', { p_text: text })) setText(''); }}>
        <input className="input flex-1 min-w-[220px]" aria-label="What do you need?" placeholder="For example: something you need for your work" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        <button className={simpleButton} disabled={busy || text.trim().length < 3}>Send</button></form>}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </SimpleSection>
  );
}
