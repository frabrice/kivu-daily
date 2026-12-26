import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as GlMap } from 'maplibre-gl';
import { Pause, Play } from 'lucide-react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mapStyle } from '../map/mapStyle';
import { along, bend, byHour, clock, DAY, ease, Lane, laneOf, MotionTrip, Outcome, P } from '../../lib/tripsMotion';

// The city in motion: every trip is a line of light from its pickup to its
// destination, at the time of day it happened. A route stays on the map after
// the car has passed, so the day slowly draws where Kivu Ride goes.
// Always at night, in the light theme too: it is the page's one stage.

export const INK: Record<Outcome, string> = { done: '#1FA98A', cancelled: '#E0703A', live: '#FFFFFF' };
const GLOW: Record<Outcome, [number, number, number]> = { done: [94, 234, 196], cancelled: [255, 150, 98], live: [255, 255, 255] };
const rgba = (o: Outcome, a: number) => `rgba(${GLOW[o].join(',')},${a})`;
const KIGALI: [[number, number], [number, number]] = [[30.02, -1.995], [30.165, -1.9]];
const SECONDS = 48; // one day
const HOLD = 3200;  // the finished picture, before it starts again
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type Drawn = Lane & { a: P; b: P; c: P };

/** Where the map is not there (old computer, no internet), the same places on plain night. */
function plainProject(w: number, h: number, view: [[number, number], [number, number]]) {
  const [[x0, y0], [x1, y1]] = view;
  const k = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.9;
  return ([lng, lat]: [number, number]): P => ({ x: w / 2 + (lng - (x0 + x1) / 2) * k, y: h / 2 - (lat - (y0 + y1) / 2) * k });
}

/** The map and the moving lights. `minute` is told outside React: it changes sixty times a second. */
function useMotion(lanes: Lane[], opts: { onMinute: (m: number) => void; playing: boolean; single?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const map = useRef<GlMap | null>(null);
  const state = useRef({ lanes, minute: 0, held: 0, dirty: true, ...opts });
  Object.assign(state.current, opts);
  const single = !!opts.single;

  useEffect(() => { const s = state.current; s.lanes = lanes; s.dirty = true; s.minute = !s.playing ? DAY : s.single ? lanes[0]?.start ?? 0 : 0; s.held = 0; s.onMinute(s.minute); }, [lanes]);

  useEffect(() => {
    if (!box.current) return;
    let gone = false, gl: GlMap | null = null;
    const only = single ? state.current.lanes[0] : null;
    const view: [[number, number], [number, number]] = only ? [[Math.min(only.from[0], only.to[0]), Math.min(only.from[1], only.to[1])], [Math.max(only.from[0], only.to[0]), Math.max(only.from[1], only.to[1])]] : KIGALI;
    const wide = () => !single && (box.current?.clientWidth ?? 0) >= 900;
    const room = () => (single ? { top: 56, bottom: 56, left: 48, right: 48 } : wide() ? { top: 40, bottom: 130, left: 380, right: 30 } : { top: 300, bottom: 140, left: 8, right: 8 });
    void import('maplibre-gl').then((m) => {
      if (gone || !box.current) return;
      const lib = m.default ?? m;
      gl = new lib.Map({
        container: box.current, style: mapStyle(true), bounds: view, fitBoundsOptions: { padding: room(), maxZoom: 14.5 },
        attributionControl: false, scrollZoom: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: false, maxBounds: [[28.2, -3.4], [31.6, -0.6]],
      });
      gl.addControl(new lib.AttributionControl({ compact: true }), 'top-right');
      // Folded behind its little i until somebody wants it.
      gl.once('load', () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
      if (wide()) gl.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
      gl.touchZoomRotate.disableRotation();
      // On a phone a finger scrolls the page; two fingers move the map.
      if (window.matchMedia('(pointer: coarse)').matches) gl.dragPan.disable();
      const moved = () => { state.current.dirty = true; };
      gl.on('move', moved); gl.on('resize', moved);
      map.current = gl; state.current.dirty = true;
    }).catch(() => { /* the lights are still drawn, on plain night */ });

    // ---- the lights
    const cv = sky.current!, ctx = cv.getContext('2d')!;
    const past = document.createElement('canvas'), pc = past.getContext('2d')!;
    let drawn: Drawn[] = [], passed = 0, raf = 0, before = 0, seen = true, w = 0, h = 0, dpr = 1;
    const size = () => {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(1.75, window.devicePixelRatio || 1); w = r.width; h = r.height;
      for (const x of [cv, past]) { x.width = Math.round(w * dpr); x.height = Math.round(h * dpr); }
      state.current.dirty = true;
    };
    const place = () => {
      const g = map.current, plain = plainProject(w, h, view);
      const to = (at: [number, number]): P => { if (!g) return plain(at); const q = g.project(at); return { x: q.x, y: q.y }; };
      drawn = state.current.lanes.map((l) => { const a = to(l.from), b = to(l.to); return { ...l, a, b, c: bend(a, b, l.side) }; }).sort((x, y) => x.end - y.end);
      pc.setTransform(dpr, 0, 0, dpr, 0, 0); pc.clearRect(0, 0, w, h); passed = 0;
    };
    // The more trips, the fainter each one: many together still read as one bright road.
    const faint = () => Math.min(0.6, Math.max(0.05, 95 / (state.current.lanes.length + 1)));
    const leave = (l: Drawn) => {
      const k = faint() * (l.outcome === 'cancelled' ? 0.55 : 1);
      pc.globalCompositeOperation = 'lighter'; pc.lineCap = 'round'; pc.setLineDash(l.outcome === 'cancelled' ? [3, 5] : []);
      pc.beginPath(); pc.moveTo(l.a.x, l.a.y); pc.quadraticCurveTo(l.c.x, l.c.y, l.b.x, l.b.y);
      if (l.outcome !== 'cancelled') { pc.strokeStyle = rgba(l.outcome, k * 0.3); pc.lineWidth = 5; pc.stroke(); }
      pc.strokeStyle = rgba(l.outcome, k); pc.lineWidth = 1.1; pc.stroke(); pc.setLineDash([]);
      pc.fillStyle = rgba(l.outcome, Math.min(0.8, k * 1.6)); pc.beginPath(); pc.arc(l.b.x, l.b.y, 1.5, 0, 7); pc.fill();
    };
    // Hundreds of cars at the same hour must not melt into one white spot.
    const calm = () => Math.min(1, Math.max(0.3, 420 / (state.current.lanes.length + 1)));
    const light = (p: P, o: Outcome, r: number, a: number) => {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, rgba(o, a)); g.addColorStop(0.25, rgba(o, a * 0.45)); g.addColorStop(1, rgba(o, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
    };
    const travel = (l: Drawn, minute: number) => {
      const t = ease(Math.min(1, Math.max(0, (minute - l.start) / (l.end - l.start))));
      const tail = Math.max(0, t - 0.42), n = 16;
      ctx.lineCap = 'butt'; // round ends would show as beads where the pieces meet
      // The pickup opens like a drop in water.
      const open = (minute - l.start) / 30;
      if (open < 1) { ctx.strokeStyle = rgba(l.outcome, 0.7 * (1 - open)); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(l.a.x, l.a.y, 2 + open * 15, 0, 7); ctx.stroke(); }
      let p = along(l.a, l.c, l.b, tail);
      for (let i = 1; i <= n; i++) {
        const q = along(l.a, l.c, l.b, tail + ((t - tail) * i) / n), k = i / n;
        ctx.strokeStyle = rgba(l.outcome, k * k * 0.95 * calm()); ctx.lineWidth = 0.6 + k * 2.2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); p = q;
      }
      light(p, l.outcome, 15, 0.75 * calm());
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, 1.9, 0, 7); ctx.fill();
    };
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const gap = now - before;
      if (gap < 21 || !seen || document.hidden || !w) { if (gap > 400) before = now; return; } // about 45 pictures a second is smooth, and kind to an old computer
      before = now;
      const s = state.current;
      const pulse = s.lanes.some((l) => l.outcome === 'live') && !still();
      if (s.playing) {
        if (s.minute >= DAY + 60) { s.held += gap; if (s.held > (s.single ? 900 : HOLD)) { s.minute = s.single ? Math.max(0, s.lanes[0]?.start ?? 0) : 0; s.held = 0; s.dirty = true; } }
        else {
          const pace = s.single ? ((s.lanes[0]?.end ?? DAY) - (s.lanes[0]?.start ?? 0)) / 2600 : DAY / (SECONDS * 1000);
          s.minute += Math.min(gap, 100) * pace;
          if (s.single && s.minute >= (s.lanes[0]?.end ?? DAY)) s.minute = DAY * 2;
        }
        s.onMinute(Math.min(DAY, s.minute));
      } else if (!s.dirty && !pulse) return;
      if (s.dirty) { place(); s.dirty = false; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const whole = !s.playing && s.minute >= DAY;
      while (passed < drawn.length && (whole || drawn[passed].end <= s.minute || s.minute >= DAY + 60)) leave(drawn[passed++]);
      ctx.globalAlpha = 1; ctx.drawImage(past, 0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (let i = passed; i < drawn.length; i++) if (drawn[i].start <= s.minute) travel(drawn[i], s.minute);
      // The trips happening right now breathe on the map, whatever the clock says.
      if (!s.single) for (const l of drawn) if (l.outcome === 'live') {
        const k = still() ? 0.4 : (now % 1800) / 1800;
        light(l.a, 'live', 14, 0.8); ctx.strokeStyle = rgba('live', 0.8 * (1 - k)); ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(l.a.x, l.a.y, 4 + k * 20, 0, 7); ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    };
    size();
    const ro = new ResizeObserver(size); ro.observe(cv);
    const io = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; state.current.dirty = true; }); io.observe(cv);
    raf = requestAnimationFrame(draw);
    return () => { gone = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); map.current = null; gl?.remove(); };
  }, [single]);

  const go = (minute: number) => { const s = state.current; s.minute = minute; s.held = 0; s.dirty = true; s.onMinute(minute); };
  return { box, sky, go };
}

/** The whole period, with the clock and the wave of the day under it. */
export default function TripsStage({ trips, children }: { trips: MotionTrip[]; children: ReactNode }) {
  const lanes = useMemo(() => trips.map(laneOf).filter((l): l is Lane => !!l), [trips]);
  const hours = useMemo(() => byHour(trips), [trips]);
  const most = Math.max(1, ...hours);
  const [playing, setPlaying] = useState(() => !still());
  const time = useRef<HTMLSpanElement>(null), slide = useRef<HTMLInputElement>(null), wave = useRef<HTMLDivElement>(null);
  const onMinute = (m: number) => {
    const at = Math.min(DAY - 1, Math.floor(m));
    if (time.current) time.current.textContent = m >= DAY ? '24:00' : clock(at);
    if (slide.current) { slide.current.value = String(Math.min(DAY, Math.floor(m))); }
    wave.current?.style.setProperty('--at', `${Math.min(100, (m / DAY) * 100)}%`);
  };
  const { box, sky, go } = useMotion(lanes, { onMinute, playing });
  return (
    <section aria-label="Every trip on the map of Kigali" className="trips-stage relative isolate overflow-hidden rounded-[24px] bg-[#0A101A] text-white">
      <div ref={box} className="!absolute inset-0" aria-hidden="true" />
      <canvas ref={sky} className="pointer-events-none absolute inset-0 h-full w-full" role="img" aria-label={`${trips.length} trips drawn as lines from pickup to destination`} />
      <div className="trips-stage-shade pointer-events-none absolute inset-0" />
      <div className="pointer-events-none relative flex min-h-[640px] flex-col justify-between lg:min-h-[max(600px,72vh)]">
        <div className="p-5 md:p-8">{children}</div>
        <div className="pointer-events-auto flex items-end gap-4 p-5 md:gap-6 md:p-8">
          <button type="button" onClick={() => { if (!playing) go(0); setPlaying(!playing); }} aria-label={playing ? 'Pause the day' : 'Play the day'}
            className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-[#0A101A] transition-transform hover:scale-105 active:scale-95 focus-visible:outline-white">
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" className="ml-0.5" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex items-baseline gap-3">
              <span ref={time} className="text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums">00:00</span>
              <span className="truncate text-[13px] text-[#A9B8CB]">Trips by hour</span>
            </div>
            <div ref={wave} className="trips-wave relative h-14">
              <div className="absolute inset-0 flex items-end gap-[2px]" aria-hidden="true">
                {hours.map((n, h) => <span key={h} title={`${clock(h * 60)}: ${n} trips`} className="flex-1 rounded-t-[4px] bg-white/30" style={{ height: `${Math.max(3, (n / most) * 100)}%` }} />)}
              </div>
              <div className="trips-wave-lit absolute inset-0 flex items-end gap-[2px]" aria-hidden="true">
                {hours.map((n, h) => <span key={h} className="flex-1 rounded-t-[4px] bg-[#5EEAC4]" style={{ height: `${Math.max(3, (n / most) * 100)}%` }} />)}
              </div>
              <input ref={slide} type="range" min={0} max={DAY} step={5} defaultValue={0} aria-label="Time of day" onChange={(e) => { setPlaying(false); go(Number(e.target.value)); }} className="trips-slide absolute inset-0 h-full w-full cursor-pointer" />
            </div>
            <div className="mt-1 flex justify-between text-[11px] tabular-nums text-[#A9B8CB]" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** One trip, travelling again and again. */
export function TripStage({ trip }: { trip: MotionTrip }) {
  const lanes = useMemo(() => { const l = laneOf(trip); return l ? [l] : []; }, [trip]);
  const [playing] = useState(() => !still());
  const { box, sky } = useMotion(lanes, { onMinute: () => {}, playing, single: true });
  if (!lanes.length) return null;
  return (
    <div className="trips-stage relative isolate h-[260px] overflow-hidden rounded-[18px] bg-[#0A101A]">
      <div ref={box} className="!absolute inset-0" aria-hidden="true" />
      <canvas ref={sky} className="pointer-events-none absolute inset-0 h-full w-full" role="img" aria-label="This trip from its pickup to its destination" />
    </div>
  );
}
