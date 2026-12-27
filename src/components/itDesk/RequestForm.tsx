import { useState } from 'react';
import Modal from '../Modal';
import { ItDesk, useItAct } from '../../lib/itDesk';

const HOW = [['solved', 'E don work. It is solved'], ['yes', 'I dey on top am'], ['later', 'Later'], ['no', 'Not possible']] as const;

/** One press and one line. The person who asked reads the answer by itself. */
export function RequestForm({ r, onClose }: { r: ItDesk['requests'][number]; onClose: (said?: string) => void }) {
  const { busy, error, act } = useItAct();
  const [how, setHow] = useState('');
  const [note, setNote] = useState('');
  const need = how !== 'yes';
  return (
    <Modal open onClose={() => onClose()} title={r.title} subtitle={`${r.who ?? 'Someone'} asked`} maxWidth="max-w-lg">
      <form className="grid gap-5 p-1 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if (await act('r', 'answer_it_request', { p_id: r.id, p_answer: how, p_note: note.trim() || null })) onClose(`Sent. ${r.who ?? 'The person'} go see your answer.`); }}>
        {r.details && <p className="whitespace-pre-wrap">{r.details}</p>}
        <fieldset className="grid sm:grid-cols-2 gap-2"><legend className="font-medium mb-2">Your answer</legend>{HOW.map(([k, l]) => (
          <label key={k} className={`min-h-[48px] flex items-center gap-3 rounded-[12px] border px-4 cursor-pointer ${how === k ? 'border-accent bg-accent-muted font-medium' : 'border-line'}`}><input type="radio" name="how" className="accent-current" checked={how === k} onChange={() => setHow(k)} />{l}</label>))}</fieldset>
        <label className="grid gap-1.5"><span className="font-medium">One line for {r.who ?? 'the person'}{!need && <span className="font-normal text-fg-muted"> (if you want)</span>}</span><textarea rows={2} className="input" maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <button className="btn-primary min-h-[48px] text-[16px]" disabled={!!busy || !how || (need && note.trim().length < 3)}>{busy ? 'Sending…' : 'Send'}</button>
      </form>
    </Modal>
  );
}
