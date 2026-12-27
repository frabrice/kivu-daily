import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAct } from '../../lib/rooms';
import { StudioPost } from '../../lib/studio';

/** On filming day: one scene fills the phone. */
export default function FilmView({ p, lead, onClose }: { p: StudioPost; lead: boolean; onClose: () => void }) {
  const { busy, error, act } = useAct(['studio']);
  const [done, setDone] = useState(() => p.scenes.map((x) => !!x.done));
  const [i, setI] = useState(() => Math.max(0, p.scenes.findIndex((x) => !x.done)));
  const n = p.scenes.length, x = p.scenes[i], left = done.filter((d) => !d).length;
  useEffect(() => { document.body.style.overflow = 'hidden'; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') setI((v) => Math.min(n - 1, v + 1)); if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1)); }; document.addEventListener('keydown', k); return () => { document.body.style.overflow = ''; document.removeEventListener('keydown', k); }; }, [n, onClose]);
  if (!x) return null;
  const mark = async (v: boolean) => {
    const next = done.map((d, j) => (j === i ? v : d)); setDone(next);
    if (!(await act('save_studio_post', { p_id: p.id, p: { scenes: p.scenes.map((s, j) => ({ ...s, done: next[j] })) } })).ok) { setDone(done); return; }
    if (v && i < n - 1) setI(i + 1);
  };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Film ${p.title}`} className="fixed inset-0 z-[80] bg-[#0B1420] text-white flex flex-col" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-center gap-3 px-4 pt-3"><p className="flex-1 min-w-0 truncate text-[#C9D3DF]">{p.title}</p><button type="button" autoFocus onClick={onClose} aria-label="Close" className="h-11 w-11 grid place-items-center rounded-full hover:bg-white/10"><X size={22} /></button></div>
      <div className="flex gap-1.5 px-4 pt-2" aria-hidden>{p.scenes.map((_, j) => <span key={j} className={`h-1.5 flex-1 rounded-full ${done[j] ? 'bg-[#8FCB8B]' : j === i ? 'bg-white' : 'bg-white/25'}`} />)}</div>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-6 flex flex-col justify-center gap-7 max-w-[720px] w-full mx-auto" aria-live="polite">
        <p className="text-[18px] text-[#C9D3DF]">Scene {i + 1} of {n}, {Math.max(1, x.to - x.from)} seconds{done[i] ? ', done' : ''}</p>
        <p className="text-[28px] sm:text-[36px] leading-[1.2] font-semibold">{x.see}</p>
        {x.words && <p className="text-[20px]"><span className="block text-[15px] text-[#C9D3DF]">Big words</span>{x.words}</p>}
        {x.voice && <p className="text-[22px] leading-snug"><span className="block text-[15px] text-[#C9D3DF]">Voice</span>{x.voice}</p>}
      </div>
      {error && <p role="alert" className="px-5 pb-2 text-[#FFB4AB]">{error}</p>}
      <div className="grid grid-cols-[56px_1fr_56px] gap-3 px-4 pb-5 max-w-[720px] w-full mx-auto">
        <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Scene before" className="h-14 grid place-items-center rounded-[14px] border border-white/30 disabled:opacity-30"><ChevronLeft /></button>
        {!lead ? <span /> : left === 0 && p.step === 'filming' ? <button type="button" disabled={busy} className="h-14 rounded-[14px] bg-white text-[#0B1420] text-[18px] font-semibold" onClick={async () => { if ((await act('move_studio_post', { p_id: p.id, p_to: 'filmed' })).ok) onClose(); }}>Everything is filmed</button>
          : <button type="button" disabled={busy} className="h-14 rounded-[14px] bg-white text-[#0B1420] text-[18px] font-semibold disabled:opacity-60" onClick={() => void mark(!done[i])}>{done[i] ? 'Film it again' : 'Scene is done'}</button>}
        <button type="button" disabled={i === n - 1} onClick={() => setI(i + 1)} aria-label="Next scene" className="h-14 grid place-items-center rounded-[14px] border border-white/30 disabled:opacity-30"><ChevronRight /></button>
      </div>
    </div>, document.body);
}
