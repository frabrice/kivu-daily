import { useEffect, useMemo, useRef, useState } from 'react';
import { ItDesk } from '../../lib/itDesk';
import { chatter, ground, headline, hillLine, hills, ridge } from '../../lib/itWalk';
import { openMrKivu } from '../../lib/mrKivuAsk';
import './hills.css';

// The landing scene (MD, 27 Dec 2026). The hills are the work itself: one hill
// for each day, as high as the saves in GitHub. Mr. Kivu leaves his corner and
// walks on them. The sky follows the hour in Kigali.

const sky = (h: number) => (h < 5 || h >= 19 ? 'night' : h < 7 || h >= 17 ? 'dusk' : 'day');
const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });

export function HillStage({ desk, problems, today, hour }: { desk: ItDesk; problems: number; today: string; hour: number }) {
  const box = useRef<HTMLDivElement>(null), man = useRef<HTMLButtonElement>(null), talk = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [say, setSay] = useState('');
  const [over, setOver] = useState<number | null>(null);
  const small = w > 0 && w < 640, ORB = small ? 52 : 68, LEG = ORB * 0.3, H = small ? 574 : 580, base = H - (small ? 180 : 122), high = small ? 104 : 156;
  const days = useMemo(() => (small ? desk.days.slice(-14) : desk.days), [desk.days, small]);
  const h = useMemo(() => (w ? hills(days, w, base, high) : []), [days, w, base, high]);
  const lines = useMemo(() => chatter(desk, problems, hour), [desk, problems, hour]);
  const top = h.length ? h.reduce((a, b) => (b.n > a.n ? b : a)) : null;
  const state = useRef({ x: -1, to: 0, rest: 0, phase: 0, line: 0, look: 1, ask: false });
  const world = useRef({ h, w, base, lines, today, ORB, LEG });
  world.current = { h, w, base, lines, today, ORB, LEG };

  useEffect(() => {
    const el = box.current; if (!el) return;
    const r = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    r.observe(el); setW(Math.round(el.clientWidth));
    // While the hills are on the screen he is here, not in his corner.
    const seen = new IntersectionObserver(([e]) => { document.body.toggleAttribute('data-kivu-out', e.isIntersecting); }, { threshold: 0.25 });
    seen.observe(el);
    return () => { r.disconnect(); seen.disconnect(); document.body.removeAttribute('data-kivu-out'); };
  }, []);

  useEffect(() => {
    if (!w) return;
    const s = state.current, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (s.x < 0 || s.x > w) { s.x = world.current.h[Math.max(0, world.current.h.length - (still ? 1 : 5))]?.x ?? w / 2; s.to = s.x; s.rest = 0; }
    let raf = 0, last = performance.now();
    const place = () => {
      const { h: hh, w: ww, base: b, ORB, LEG } = world.current, y = ground(hh, s.x, b), m = man.current, t = talk.current;
      if (m) {
        const slope = ground(hh, s.x + 5, b) - ground(hh, s.x - 5, b);
        m.style.transform = `translate(${s.x - ORB / 2}px, ${y - ORB - LEG + 3 - Math.abs(Math.sin(s.phase)) * 4}px)`;
        m.style.setProperty('--tilt', `${Math.max(-16, Math.min(16, slope * 1.2))}deg`);
        m.style.setProperty('--leg', `${Math.sin(s.phase) * 24}deg`);
        m.style.setProperty('--look', `${s.look * 4}px`);
      }
      if (t) { const half = t.offsetWidth / 2 + 8, x = Math.max(half, Math.min(ww - half, s.x)); t.style.transform = `translate(${x}px, ${y - ORB - LEG - 20}px) translate(-50%, -100%)`; t.style.setProperty('--tail', `${s.x - x}px`); }
    };
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const far = s.to - s.x;
      if (Math.abs(far) > 2) {
        s.look = Math.sign(far); s.phase += dt * 9;
        s.x += Math.sign(far) * Math.min(Math.abs(far), dt * (s.ask ? 230 : 46));
      } else {
        if (s.ask) { s.ask = false; s.phase = 0; s.rest = 5; }
        else if (s.rest <= 0) {
          const { lines: l, h: hh } = world.current;
          if (l.length) { setSay(l[s.line % l.length]); s.line += 1; }
          s.phase = 0; s.rest = 6; s.to = s.x;
          (s as { next?: number }).next = hh[Math.floor(Math.random() * hh.length)]?.x ?? s.x;
        }
        s.rest -= dt;
        if (s.rest <= 0) s.to = (s as { next?: number }).next ?? s.x;
      }
      place();
      raf = requestAnimationFrame(step);
    };
    if (still) { setSay(world.current.lines[1] ?? world.current.lines[0] ?? ''); place(); return; }
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [w, h]);

  const near = (clientX: number) => { const r = box.current!.getBoundingClientRect(), x = clientX - r.left; return h.reduce((a, b, i) => (Math.abs(b.x - x) < Math.abs(h[a].x - x) ? i : a), 0); };
  const walkTo = (i: number) => { if (!h[i]) return; const s = state.current; s.to = h[i].x; s.ask = true; (s as { next?: number }).next = undefined; setSay(hillLine(h[i], today)); if (Math.abs(s.x - s.to) <= 2) s.to += 3; };
  const mode = sky(hour), down = !!desk.app?.down;
  const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const mark = over !== null && h[over] ? h[over] : top && top.n > 0 ? top : null;

  return (
    <section ref={box} className="hill-stage" data-sky={mode} data-down={down || undefined} style={{ height: H }} aria-label="Your work of the last days">
      {w > 0 && (
        <svg width={w} height={H} className="absolute inset-0" aria-hidden onPointerMove={(e) => e.pointerType === 'mouse' && setOver(near(e.clientX))} onPointerLeave={() => setOver(null)} onClick={(e) => { const i = near(e.clientX); setOver(i); walkTo(i); }}>
          {mode === 'night' && Array.from({ length: small ? 26 : 60 }, (_, i) => <circle key={i} className="hill-star" cx={(i * 197.3) % w} cy={(i * 71.7) % (H * 0.5)} r={i % 7 === 0 ? 1.6 : 0.9} />)}
          <circle className="hill-sun" cx={small ? w - 54 : w * 0.86} cy={mode === 'dusk' ? base - 60 : small ? 58 : 92} r={small ? 24 : 38} />
          <path className="hill-back" d={`${ridge(h.map((x, i) => ({ ...x, y: h[h.length - 1 - i].y })), w, base, 0.62, -26)}L${w},${H}L0,${H}Z`} />
          <path className="hill-body" d={`${ridge(h, w, base)}L${w},${H}L0,${H}Z`} />
          {Array.from({ length: 9 }, (_, k) => <path key={k} className="hill-line" style={{ opacity: 0.62 - k * 0.055 }} d={ridge(h, w, base, 1 - (k + 1) * 0.1, (k + 1) * 5)} />)}
          <path className="hill-top" d={ridge(h, w, base)} />
          {mark && <g><line className="hill-mark" x1={mark.x} x2={mark.x} y1={mark.y} y2={base + 14} /><text className="hill-text" x={Math.max(66, Math.min(w - 66, mark.x))} y={base + 32} textAnchor="middle">{short(mark.d)}: {mark.n} save{mark.n === 1 ? '' : 's'}</text></g>}
        </svg>
      )}
      <div className="hill-head">
        <p>How far, {desk.name ?? 'boss'}.</p>
        <h1>{headline(desk, problems)}</h1>
      </div>
      <div ref={talk} className="hill-talk" aria-hidden key={say}>{say && <span>{say}</span>}</div>
      <button ref={man} type="button" className="hill-man" style={{ width: ORB, height: ORB + LEG }} onClick={openMrKivu} aria-label="Talk to Mr. Kivu">
        <span className="hill-legs"><i /><i /></span>
        <span className="hill-ball"><span className="mk-orb block" data-state="idle" style={{ width: ORB, height: ORB }} /><svg className="hill-phones" viewBox="0 0 68 68" aria-hidden><path d="M5 36C3 14 18 1 34 1s31 13 29 35" /><rect x="-2" y="28" width="11" height="21" rx="5.5" /><rect x="59" y="28" width="11" height="21" rx="5.5" /></svg><span className="hill-eyes"><i /><i /></span></span>
      </button>
      <dl className="hill-ground">
        <div><dt>The app</dt><dd>{down ? 'No answer' : 'Dey answer'}{desk.app?.ok_at && <small>{down ? `since ${hm(desk.app.down!)}` : `checked ${hm(desk.app.ok_at)}`}</small>}</dd></div>
        <div><dt>Trips today</dt><dd>{desk.trips.asked}<small>{desk.trips.done} finished</small></dd></div>
        <div><dt>Drivers online</dt><dd>{desk.online}</dd></div>
        <div><dt>Your saves, 7 days</dt><dd>{desk.week}<small>{desk.total.toLocaleString('en-US')} since October</small></dd></div>
      </dl>
    </section>
  );
}
