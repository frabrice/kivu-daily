import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { useStudioUrl } from '../../lib/studio';
import { Card, cardScenes, Show, stampOf } from '../../lib/showRules';
import { totalSeconds } from '../../lib/studioRules';

const CSS = `
@keyframes sp-fall{0%{transform:translateY(-130%) rotate(calc(var(--r) - 18deg))}55%{transform:translateY(0) rotate(var(--r))}70%{transform:translateY(-5%) rotate(calc(var(--r) + 2deg))}100%{transform:translateY(0) rotate(var(--r))}}
@keyframes sp-stamp{0%{transform:scale(3) rotate(-30deg);opacity:0}60%{transform:scale(.92) rotate(-10deg);opacity:1}100%{transform:scale(1) rotate(-10deg);opacity:1}}
@keyframes sp-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.sp-fall{animation:sp-fall .75s cubic-bezier(.3,.9,.4,1) both;animation-delay:var(--d,0s);transform:rotate(var(--r))}
.sp-stamp{animation:sp-stamp .4s ease-out both;animation-delay:var(--d,0s);transform:rotate(-10deg)}
.sp-in{animation:sp-in .3s ease-out both}
.sp-off *{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.sp-fall,.sp-stamp,.sp-in{animation:none}}`;
const NAVY = '#14233A', GREEN = '#517A4F';

function Snap({ path, name, n, car, r, d, className }: { path?: string | null; name: string; n?: number; car?: boolean; r: number; d: number; className: string }) {
  const url = useStudioUrl(path ?? null);
  return (
    <div className={`sp-fall absolute bg-white shadow-[0_14px_40px_rgba(20,35,58,.35)] ${car ? 'p-[1.6%]' : 'p-[2.2%] pb-[7%]'} rounded-[6px] ${className}`} style={{ '--r': `${r}deg`, '--d': `${d}s` } as React.CSSProperties}>
      <div className={`${car ? 'aspect-[4/3]' : 'aspect-[4/5]'} w-full overflow-hidden rounded-[3px] bg-[#E3E8E2] grid place-items-center`}>{url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <span className="text-[13px] text-[#5B6675] px-2 text-center">{car ? name || 'The car' : 'The photo comes here'}</span>}</div>
      {n !== undefined && <span className="absolute -left-[7%] -top-[5%] h-[52px] w-[52px] grid place-items-center rounded-full text-white text-[26px] font-bold" style={{ background: GREEN }}>{n}</span>}
    </div>
  );
}

/** Plays the script with its real times: photos fall, stamps land. For the eye and the rhythm; the real video is made after. */
export default function ShowPlay({ show, cards, opens, closes, onClose }: { show: Show; cards: Card[]; opens: string; closes: string; onClose: () => void }) {
  const ours = cards.filter((c) => c.name.trim());
  const { scenes, beats } = cardScenes(show, cards, opens, closes), total = totalSeconds(scenes);
  const [t, setT] = useState(0), [on, setOn] = useState(true), [loud, setLoud] = useState(true), [round, setRound] = useState(0);
  const ctx = useRef<AudioContext | null>(null);
  const boom = (after = 0) => {
    if (!loud || typeof AudioContext === 'undefined') return;
    const c = (ctx.current ??= new AudioContext()), at = c.currentTime + after, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(150, at); o.frequency.exponentialRampToValueAtTime(38, at + 0.32); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.7, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
    o.connect(g).connect(c.destination); o.start(at); o.stop(at + 0.45);
  };
  useEffect(() => { if (!on) return; let last = performance.now(); const id = window.setInterval(() => { const n = performance.now(), gone = (n - last) / 1000; last = n; setT((v) => Math.min(total, v + gone)); }, 100); return () => window.clearInterval(id); }, [on, total]);
  useEffect(() => { if (t >= total) setOn(false); }, [t, total]);
  useEffect(() => { document.body.style.overflow = 'hidden'; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); return () => { document.body.style.overflow = ''; document.removeEventListener('keydown', k); void ctx.current?.close(); ctx.current = null; }; }, [onClose]);
  const i = Math.max(0, scenes.findIndex((s) => t < s.to) === -1 ? scenes.length - 1 : scenes.findIndex((s) => t < s.to)), b = beats[i], sc = scenes[i], card = b && b.card >= 0 ? ours[b.card] : null;
  useEffect(() => {
    if (!on || !b) return;
    if (b.part === 'open') ours.forEach((_, j) => boom(0.4 + j * 0.28)); else if (b.part === 'drop') { boom(0.4); if (show.card_kind === 'driver') boom(1.5); } else if (b.part === 'story' && card && stampOf(card)) boom(Math.max(1, sc.to - sc.from - 1.4)); else if (b.part === 'close') boom(0.4);
  }, [i, round]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!sc || !b) return null;
  const again = () => { setT(0); setRound((r) => r + 1); setOn(true); };
  const btn = 'h-12 w-12 grid place-items-center rounded-full hover:bg-white/10';
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Play ${show.name}`} className="fixed inset-0 z-[80] bg-[#0B1420] text-white flex flex-col items-center" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <style>{CSS}</style>
      <div className="w-full flex items-center px-3 pt-2"><p className="flex-1 min-w-0 truncate px-1 text-[#C9D3DF]">The rhythm, not the final video</p><button type="button" autoFocus aria-label="Close" className={btn} onClick={onClose}><X size={22} /></button></div>
      <div className="flex-1 min-h-0 w-full grid place-items-center px-3">
        <div className={`relative aspect-[9/16] h-full max-h-[760px] max-w-full overflow-hidden rounded-[22px] ${on ? '' : 'sp-off'}`} style={{ background: `linear-gradient(180deg,#F7F9F5,#DDE7DA)`, color: NAVY }}>
          {b.part === 'open' && <div key={`o${round}`}>{ours.map((c, j) => <Snap key={j} path={c.photo} name={c.name} r={[-9, 6, -3, 10, -6][j % 5]} d={0.05 + j * 0.28} className={`w-[40%] ${['left-[4%] top-[3%]', 'right-[4%] top-[5%]', 'left-[30%] top-[21%]', 'left-[4%] top-[38%]', 'right-[4%] top-[39%]'][j % 5]}`} />)}</div>}
          {card && <div key={`c${b.card}${round}`}>
            <Snap path={card.photo} name={card.name} n={b.card + 1} r={-4} d={0} className="w-[60%] left-[9%] top-[7%]" />
            {show.card_kind === 'driver' && (card.car_photo || card.car) && <Snap car path={card.car_photo} name={card.car ?? ''} r={5} d={1.1} className="w-[50%] right-[4%] top-[47%]" />}
            <p className="sp-in absolute left-[8%] right-[8%] top-[72%] text-[34px] leading-none font-extrabold uppercase tracking-[-0.02em] truncate">{card.name}</p>
            {card.car && <p className="sp-in absolute left-[8%] right-[8%] top-[78.5%] text-[17px] font-semibold" style={{ color: GREEN }}>{card.car}</p>}
            {b.part === 'story' && stampOf(card) && <span className="sp-stamp absolute left-[7%] top-[55%] rounded-[8px] border-[4px] bg-white/90 px-3 py-1 text-[22px] font-extrabold uppercase max-w-[60%] leading-tight" style={{ color: GREEN, borderColor: GREEN, '--d': `${Math.max(0.6, sc.to - sc.from - 1.8)}s` } as React.CSSProperties}>{stampOf(card)}</span>}
          </div>}
          {b.part === 'close' && <div key={`e${round}`}>{ours.map((c, j) => <Snap key={j} path={c.photo} name={c.name} n={ours.length > 1 ? j + 1 : undefined} r={[-5, 4, -2, 5, -4][j % 5]} d={j * 0.08} className={`w-[29%] ${['left-[5%] top-[7%]', 'left-[36%] top-[5%]', 'right-[4%] top-[8%]', 'left-[19%] top-[34%]', 'right-[17%] top-[35%]'][j % 5]}`} />)}<img src="/kivu-ride-logo.png" alt="" className="absolute left-[8%] top-[61%] h-[44px] w-[44px] rounded-[10px]" /><p className="absolute left-[24%] right-[6%] top-[61.5%] text-[14px] font-semibold leading-tight">Kivu Ride<br />Beyond Transport, Into the Future</p></div>}
          {(b.part === 'open' || b.part === 'close') && <p key={`w${i}${round}`} className="sp-in absolute left-[7%] right-[7%] bottom-[14.5%] text-[36px] leading-[.98] font-extrabold uppercase tracking-[-0.02em]">{sc.words}</p>}
          <p key={`v${i}`} aria-live="polite" className="absolute inset-x-[5%] bottom-[3%] rounded-[12px] bg-[#14233A] text-white px-4 py-2.5 text-[15px] leading-snug">{sc.voice}</p>
        </div>
      </div>
      <div className="w-full max-w-[460px] px-4 py-2 flex items-center gap-2">
        {t >= total ? <button type="button" aria-label="Play it again" className={btn} onClick={again}><RotateCcw size={20} /></button> : <button type="button" aria-label={on ? 'Stop here' : 'Play'} className={btn} onClick={() => setOn(!on)}>{on ? <Pause size={20} /> : <Play size={20} />}</button>}
        <input type="range" aria-label="Go to a second" min={0} max={total} step={0.1} value={t} className="flex-1 min-w-0 accent-[#8FCB8B]" onChange={(e) => setT(Number(e.target.value))} /><span className="tabular-nums text-[14px] w-[64px] text-right">{Math.floor(t)} of {total}</span>
        <button type="button" aria-label={loud ? 'Sound off' : 'Sound on'} className={btn} onClick={() => setLoud(!loud)}>{loud ? <Volume2 size={20} /> : <VolumeX size={20} />}</button></div>
    </div>, document.body);
}
