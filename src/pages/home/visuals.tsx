// The living pictures in each department's home hero. Each one is drawn from
// the department's real numbers, and moves gently; motion stops for people who
// ask their system for less of it.

const REDUCE = '@media (prefers-reduced-motion: reduce){.kv *{animation:none!important}}';
const W = 400, H = 220;

// A tiny seeded random, so the decoration is the same on every load.
function rand(seed: number) { let s = seed; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }

/** IT: a circuit board; its live trace is trips requested per hour today. */
export function CircuitPulse({ hours, nowHour, accent }: { hours: number[]; nowHour: number; accent: string }) {
  const max = Math.max(1, ...hours);
  const x = (h: number) => 16 + (h / 23) * (W - 32);
  const y = (v: number) => 176 - (v / max) * 124;
  const pts = hours.slice(0, nowHour + 1).map((v, h) => `${x(h)},${y(v)}`);
  const line = pts.length > 1 ? `M${pts.join(' L')}` : `M${x(0)},${y(0)} L${x(0) + 1},${y(0)}`;
  const r = rand(7);
  const traces = Array.from({ length: 9 }, (_, i) => {
    const x0 = 10 + r() * (W - 60), y0 = 14 + r() * (H - 30), dx = 30 + r() * 80, dy = (r() > 0.5 ? 1 : -1) * (12 + r() * 30);
    return { d: `M${x0},${y0} h${dx} l${Math.abs(dy) / 2},${dy} h${30 + r() * 40}`, end: [x0 + dx + Math.abs(dy) / 2 + 30, y0 + dy], i };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="kv w-full h-full" role="img" aria-label={`Trips requested per hour today: ${hours.slice(0, nowHour + 1).reduce((a, b) => a + b, 0)} so far`}>
      <style>{`.kv .tr{stroke-dasharray:4 6;animation:kvflow 6s linear infinite}.kv .pulse{stroke-dasharray:900;stroke-dashoffset:900;animation:kvdraw 2.4s ease-out forwards}.kv .ring{transform-box:fill-box;transform-origin:center;animation:kvping 2s ease-out infinite}@keyframes kvflow{to{stroke-dashoffset:-60}}@keyframes kvdraw{to{stroke-dashoffset:0}}@keyframes kvping{0%{transform:scale(1);opacity:.9}100%{transform:scale(3.2);opacity:0}}${REDUCE}`}</style>
      <defs>
        <linearGradient id="kvpf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={accent} stopOpacity=".35" /><stop offset="1" stopColor={accent} stopOpacity="0" /></linearGradient>
      </defs>
      {traces.map((t) => <g key={t.i} opacity=".28"><path className="tr" d={t.d} fill="none" stroke={accent} strokeWidth="1.2" /><circle cx={t.end[0]} cy={t.end[1]} r="2.6" fill={accent} /></g>)}
      {[0, 6, 12, 18, 23].map((h) => <text key={h} x={x(h)} y={H - 10} fontSize="9" fill="rgba(255,255,255,.55)" textAnchor="middle">{h}h</text>)}
      <line x1="16" x2={W - 16} y1="176" y2="176" stroke="rgba(255,255,255,.18)" />
      {pts.length > 1 && <path d={`${line} L${x(nowHour)},176 L${x(0)},176 Z`} fill="url(#kvpf)" />}
      <path className="pulse" d={line} fill="none" stroke={accent} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
      <circle className="ring" cx={x(nowHour)} cy={y(hours[nowHour] ?? 0)} r="4" fill="none" stroke={accent} strokeWidth="1.5" />
      <circle cx={x(nowHour)} cy={y(hours[nowHour] ?? 0)} r="4" fill={accent} />
    </svg>
  );
}

/** Call Center: a sound wave; each bar is an hour of today's calls. */
export function SoundWave({ hours, nowHour, accent }: { hours: number[]; nowHour: number; accent: string }) {
  const max = Math.max(1, ...hours);
  const bw = (W - 32) / 24;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="kv w-full h-full" role="img" aria-label={`Calls by hour today: ${hours.reduce((a, b) => a + b, 0)} so far`}>
      <style>{`.kv .bar{transform-box:fill-box;transform-origin:center;animation:kvbreath 2.8s ease-in-out infinite}@keyframes kvbreath{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.82)}}${REDUCE}`}</style>
      <line x1="16" x2={W - 16} y1={H / 2 - 8} y2={H / 2 - 8} stroke="rgba(255,255,255,.15)" />
      {hours.map((v, h) => {
        const hh = 4 + (v / max) * 150, past = h <= nowHour;
        return <rect key={h} className={past && v ? 'bar' : ''} style={{ animationDelay: `${(h % 6) * 0.22}s` }} x={16 + h * bw + bw * 0.18} y={H / 2 - 8 - hh / 2} width={bw * 0.64} height={hh} rx={bw * 0.32}
          fill={accent} opacity={past ? (h === nowHour ? 1 : 0.8) : 0.18} />;
      })}
      {[0, 6, 12, 18, 23].map((h) => <text key={h} x={16 + h * bw + bw / 2} y={H - 8} fontSize="9" fill="rgba(255,255,255,.55)" textAnchor="middle">{h}h</text>)}
    </svg>
  );
}

/** Fleet: a road; every car working today drives on it, the rest are parked. */
export function Road({ working, total, accent }: { working: number; total: number; accent: string }) {
  const r = rand(3);
  const driving = Math.min(working, 24), parked = Math.min(Math.max(0, total - working), 28);
  const lanes = [52, 92, 132];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="kv w-full h-full" role="img" aria-label={`${working} of ${total} cars working today`}>
      <style>{`.kv .dash{stroke-dasharray:16 14;animation:kvroad 1.2s linear infinite}.kv .car{animation:kvdrive linear infinite}@keyframes kvroad{to{stroke-dashoffset:-30}}@keyframes kvdrive{from{transform:translateX(-60px)}to{transform:translateX(${W + 60}px)}}${REDUCE}`}</style>
      <rect x="0" y="30" width={W} height="124" rx="10" fill="rgba(255,255,255,.06)" />
      {[72, 112].map((y) => <line key={y} className="dash" x1="0" x2={W} y1={y} y2={y} stroke="rgba(255,255,255,.35)" strokeWidth="2" />)}
      {Array.from({ length: driving }, (_, i) => {
        const lane = lanes[i % 3], dur = 5 + r() * 6, delay = -r() * dur;
        return (
          <g key={i} className="car" style={{ animationDuration: `${dur}s`, animationDelay: `${delay}s` }}>
            <rect x="0" y={lane - 8} width="30" height="16" rx="6" fill={accent} />
            <rect x="19" y={lane - 5} width="7" height="10" rx="2" fill="rgba(0,0,0,.25)" />
            <circle cx="31" cy={lane - 4} r="1.6" fill="#FFF6C9" /><circle cx="31" cy={lane + 4} r="1.6" fill="#FFF6C9" />
          </g>
        );
      })}
      <text x="8" y="176" fontSize="9" fill="rgba(255,255,255,.6)">Not working today</text>
      {Array.from({ length: parked }, (_, i) => <rect key={i} x={8 + (i % 14) * 27} y={184 + Math.floor(i / 14) * 15} width="22" height="11" rx="4" fill="rgba(255,255,255,.22)" />)}
    </svg>
  );
}

/** Finance: a river; money in flows above the line, money out below, day by day. */
export function River({ inn, out, accent, warm }: { inn: number[]; out: number[]; accent: string; warm: string }) {
  const n = Math.max(2, inn.length), max = Math.max(1, ...inn, ...out);
  const mid = H / 2 - 6, x = (i: number) => 12 + (i / (n - 1)) * (W - 24);
  const curve = (vals: number[], dir: 1 | -1) => {
    const p = vals.map((v, i) => [x(i), mid - dir * (4 + (v / max) * 78)] as const);
    let d = `M${x(0)},${mid} L${p[0][0]},${p[0][1]}`;
    for (let i = 1; i < p.length; i++) { const cx = (p[i - 1][0] + p[i][0]) / 2; d += ` C${cx},${p[i - 1][1]} ${cx},${p[i][1]} ${p[i][0]},${p[i][1]}`; }
    return `${d} L${x(n - 1)},${mid} Z`;
  };
  const r = rand(11);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="kv w-full h-full" role="img" aria-label={`Money in and out over the last ${n} days`}>
      <style>{`.kv .drop{animation:kvswim linear infinite}@keyframes kvswim{from{transform:translateX(-20px)}to{transform:translateX(${W + 20}px)}}${REDUCE}`}</style>
      <defs>
        <linearGradient id="kvin" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={accent} stopOpacity=".95" /><stop offset="1" stopColor={accent} stopOpacity=".25" /></linearGradient>
        <linearGradient id="kvout" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stopColor={warm} stopOpacity=".9" /><stop offset="1" stopColor={warm} stopOpacity=".2" /></linearGradient>
      </defs>
      <path d={curve(inn, 1)} fill="url(#kvin)" />
      <path d={curve(out, -1)} fill="url(#kvout)" />
      <line x1="12" x2={W - 12} y1={mid} y2={mid} stroke="rgba(255,255,255,.5)" />
      {Array.from({ length: 14 }, (_, i) => <circle key={i} className="drop" style={{ animationDuration: `${6 + r() * 6}s`, animationDelay: `${-r() * 10}s` }} cx="0" cy={mid + (r() - 0.5) * 18} r={1 + r() * 1.4} fill="rgba(255,255,255,.75)" />)}
      <text x="14" y="18" fontSize="10" fill="rgba(255,255,255,.75)">In</text>
      <text x="14" y={H - 22} fontSize="10" fill="rgba(255,255,255,.75)">Out</text>
    </svg>
  );
}

/** Growth: a night sky; every company, partner and campaign is a star. */
export function Constellation({ stars, accent }: { stars: { label: string; big?: boolean }[]; accent: string }) {
  const r = rand(5);
  const pos = stars.map((s, i) => ({ ...s, x: 30 + r() * (W - 60), y: 24 + r() * (H - 60), i }));
  const dust = Array.from({ length: 60 }, () => ({ x: r() * W, y: r() * H, s: r() * 1.2 + 0.3, d: r() * 4 }));
  const links: [number, number][] = [];
  pos.forEach((a) => { const near = pos.filter((b) => b.i !== a.i).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0]; if (near && !links.some(([u, v]) => (u === near.i && v === a.i))) links.push([a.i, near.i]); });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="kv w-full h-full" role="img" aria-label={`${stars.length} companies, partners and campaigns`}>
      <style>{`.kv .tw{animation:kvtw 3.2s ease-in-out infinite}@keyframes kvtw{0%,100%{opacity:.25}50%{opacity:1}}${REDUCE}`}</style>
      {dust.map((d, i) => <circle key={i} className="tw" style={{ animationDelay: `${d.d}s` }} cx={d.x} cy={d.y} r={d.s} fill="#fff" />)}
      {links.map(([a, b]) => <line key={`${a}-${b}`} x1={pos[a].x} y1={pos[a].y} x2={pos[b].x} y2={pos[b].y} stroke={accent} strokeOpacity=".45" />)}
      {pos.map((s) => (
        <g key={s.i}>
          <circle cx={s.x} cy={s.y} r={s.big ? 9 : 5} fill={accent} opacity=".25" className="tw" style={{ animationDelay: `${s.i * 0.4}s` }} />
          <circle cx={s.x} cy={s.y} r={s.big ? 4 : 2.6} fill="#fff" />
          <text x={s.x + 8} y={s.y + 3} fontSize="9" fill="rgba(255,255,255,.8)">{s.label.length > 22 ? `${s.label.slice(0, 21)}…` : s.label}</text>
        </g>
      ))}
    </svg>
  );
}
