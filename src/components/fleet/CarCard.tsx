import { useId } from 'react';
import { ChevronDown, ExternalLink, Repeat, UserPlus } from 'lucide-react';
import { MenuItem, MenuLabel, Popover } from '../../ui/Popover';
import { CarCard as Car, CarCardDriver, cardState, carFill, daysSince, IDLE_LABEL } from '../../lib/carCards';

// One car as a showroom card (design A, Administration 21 Dec 2026): the
// front-view photo on a soft studio floor, the plate, the state, the
// driver (online or not), the owner and the fines.

const STAGE = { background: 'radial-gradient(120% 90% at 50% 100%, rgb(var(--c-line)) 0%, rgb(var(--c-surface-2)) 55%, rgb(var(--c-surface-1)) 100%)' };

/** A Kivu Ride car seen from the front, in the car's own colour, with a
 *  blank plate: what every car shows until its real photo is added. */
export function CarArt({ color, className = '' }: { color: string | null; className?: string }) {
  const fill = carFill(color);
  const id = useId().replace(/:/g, '');
  const edge = 'rgba(15,25,38,.18)';
  return (
    <svg viewBox="0 0 260 172" className={className} role="img" aria-label="Kivu Ride car, front view (no photo yet)">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4a5c70" /><stop offset=".55" stopColor="#202b37" /><stop offset="1" stopColor="#141b23" /></linearGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".32" /><stop offset=".45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".16" /></linearGradient>
        <radialGradient id={`h${id}`} cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#cfe9ff" /></radialGradient>
      </defs>
      {/* Shadow and tyres */}
      <ellipse cx="130" cy="160" rx="116" ry="9" fill="#000" opacity=".22" />
      <rect x="34" y="128" width="34" height="30" rx="8" fill="#1a1e23" /><rect x="192" y="128" width="34" height="30" rx="8" fill="#1a1e23" />
      {/* Kivu Ride roof sign */}
      <rect x="112" y="20" width="36" height="5" rx="1.5" fill="#17263A" />
      <rect x="94" y="4" width="72" height="18" rx="5" fill="#517A4F" />
      <rect x="94" y="4" width="72" height="9" rx="5" fill="#fff" opacity=".12" />
      <text x="130" y="16.6" textAnchor="middle" fontFamily="Inter, system-ui, sans-serif" fontSize="9" fontWeight="800" letterSpacing="1.4" fill="#fff">KIVU RIDE</text>
      {/* Cabin, windscreen and mirrors */}
      <path d="M64 80 L83 36 Q87 27 97 27 L163 27 Q173 27 177 36 L196 80 Z" fill={fill} stroke={edge} strokeWidth="1" />
      <path d="M75 77 L90 41 Q93 34 100 34 L160 34 Q167 34 170 41 L185 77 Z" fill={`url(#g${id})`} />
      <path d="M96 38 L118 38 L97 74 L80 74 Z" fill="#fff" opacity=".13" />
      <path d="M123 38 L131 38 L110 74 L102 74 Z" fill="#fff" opacity=".07" />
      <path d="M56 72 L38 66 Q32 66 32 72 L34 80 L58 80 Z" fill={fill} stroke={edge} strokeWidth="1" />
      <path d="M204 72 L222 66 Q228 66 228 72 L226 80 L202 80 Z" fill={fill} stroke={edge} strokeWidth="1" />
      {/* Body */}
      <path d="M22 102 Q24 82 50 78 L210 78 Q236 82 238 102 L242 136 Q242 147 231 147 L29 147 Q18 147 18 136 Z" fill={fill} stroke={edge} strokeWidth="1" />
      <path d="M22 102 Q24 82 50 78 L210 78 Q236 82 238 102 L242 136 Q242 147 231 147 L29 147 Q18 147 18 136 Z" fill={`url(#s${id})`} />
      <path d="M36 88 Q130 77 224 88" stroke="#fff" strokeWidth="2" fill="none" opacity=".4" />
      <path d="M92 80 L104 96 M168 80 L156 96" stroke={edge} strokeWidth="1" fill="none" />
      {/* Headlights joined by an LED bar */}
      <path d="M30 97 L94 103 L91 111 L33 107 Z" fill={`url(#h${id})`} stroke="#9fd2ff" strokeWidth=".8" />
      <path d="M230 97 L166 103 L169 111 L227 107 Z" fill={`url(#h${id})`} stroke="#9fd2ff" strokeWidth=".8" />
      <path d="M38 101 L86 105 M222 101 L174 105" stroke="#7cc4ff" strokeWidth="1.6" />
      <path d="M94 106 L166 106" stroke="#dff1ff" strokeWidth="2" strokeLinecap="round" />
      {/* Kivu Ride badge */}
      <circle cx="130" cy="117" r="8.5" fill="#517A4F" stroke="#fff" strokeWidth="1.5" />
      <text x="130" y="120.6" textAnchor="middle" fontFamily="Inter, system-ui, sans-serif" fontSize="10" fontWeight="800" fill="#fff">K</text>
      {/* Lower intake, green line, blank plate, fog lights */}
      <path d="M70 126 L190 126 L182 142 L78 142 Z" fill="#14191f" opacity=".85" />
      <path d="M34 131 L68 131 M192 131 L226 131" stroke="#517A4F" strokeWidth="3" strokeLinecap="round" />
      <rect x="106" y="129" width="48" height="11" rx="2" fill="#fff" stroke="#17263A" strokeWidth="1" />
      <rect x="108" y="131" width="4" height="7" rx="1" fill="#517A4F" />
      <circle cx="46" cy="140" r="3" fill="#eaf3fb" opacity=".8" /><circle cx="214" cy="140" r="3" fill="#eaf3fb" opacity=".8" />
    </svg>
  );
}

/** The car's photo on its stage, or the drawn car. */
export function CarPhoto({ url, color, plate, className = 'h-[200px]' }: { url: string | null; color: string | null; plate: string; className?: string }) {
  return (
    <div className={`relative flex items-end justify-center overflow-hidden ${className}`} style={STAGE}>
      {url
        ? <img src={url} alt={`${plate}, front view`} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
        : <CarArt color={color} className="w-[68%] max-w-[270px] h-auto mb-2" />}
    </div>
  );
}

/** The number plate, drawn like one. */
export function Plate({ plate, big = false }: { plate: string; big?: boolean }) {
  return (
    <span className={`inline-flex items-center ${big ? 'h-9 px-3 text-[19px]' : 'h-7 px-2.5 text-[15px]'} rounded-md border-[1.5px] border-navy bg-white font-mono font-bold tracking-[0.06em] text-navy whitespace-nowrap`}>
      {plate}
    </span>
  );
}

const PILL = 'inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-full text-[12px] font-semibold shadow-sm';

/** Working, for a company, stopped (why, how long), or no driver. */
export function StatePill({ car }: { car: Car }) {
  const s = cardState(car);
  const n = s === 'stopped' ? daysSince(car.idle_since) : null;
  const label = s === 'working' ? 'Working' : s === 'company' ? car.company! : s === 'no_driver' ? 'No driver'
    : `${car.idle_reason === 'other' && car.idle_note ? car.idle_note : IDLE_LABEL[car.idle_reason!] ?? 'Stopped'}${n ? ` · ${n} day${n === 1 ? '' : 's'}` : ''}`;
  const tone = s === 'working' || s === 'company' ? 'text-success bg-success-muted' : s === 'stopped' ? 'text-danger bg-danger-muted' : 'text-fg-muted bg-inset';
  const dot = s === 'working' || s === 'company' ? 'bg-success' : s === 'stopped' ? 'bg-danger' : 'bg-fg-subtle';
  return <span className={`${PILL} ${tone} backdrop-blur-sm max-w-[180px]`}><span className={`w-[7px] h-[7px] rounded-full shrink-0 ${dot}`} /><span className="truncate">{label}</span></span>;
}

export function FinesPill({ n }: { n: number }) {
  return n
    ? <span className={`${PILL} text-attention bg-attention-muted backdrop-blur-sm`}>{n} fine{n === 1 ? '' : 's'}</span>
    : <span className={`${PILL} font-medium text-fg-muted bg-surface/80 backdrop-blur-sm`}>No fines</span>;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
}

/** What someone who may change drivers can do from a card (Fleet, Finance, Recovery, Administration). */
export interface DriverActions {
  replace: (d: CarCardDriver) => void;
  putOn: () => void;
  open?: (d: CarCardDriver) => void;
}

function Avatar({ d }: { d: CarCardDriver }) {
  return (
    <span className="relative w-[34px] h-[34px] shrink-0 rounded-full bg-brand-200 text-brand-700 dark:bg-brand/30 dark:text-brand-200 text-[12px] font-bold flex items-center justify-center">
      {initials(d.name)}
      <span className={`absolute -right-px -bottom-px w-[11px] h-[11px] rounded-full border-2 border-surface ${d.online ? 'bg-success' : 'bg-fg-subtle/60'}`} title={d.online ? 'Online in the Kivu Ride app now' : 'Offline'} />
    </span>
  );
}

function DriverLine({ d }: { d: CarCardDriver }) {
  return (
    <span className="flex items-center gap-2.5 min-w-0 flex-1">
      <Avatar d={d} />
      <span className="min-w-0 text-left">
        <span className="block text-[14px] font-semibold truncate">{d.name}</span>
        <span className="block text-[12px] text-fg-muted truncate">{d.online ? <span className="text-success font-semibold">Online now</span> : 'Offline'}{d.shift ? ` · ${d.shift}` : ''}</span>
      </span>
    </span>
  );
}

/** The driver(s) on the car, a green dot when they are online in the app now.
 *  With actions: each driver opens a menu to replace them; an empty car offers to put one on. */
export function CarDrivers({ car, actions }: { car: Car; actions?: DriverActions }) {
  if (!car.drivers.length) return (
    <div className="flex items-center gap-2.5">
      <span className="w-[34px] h-[34px] shrink-0 rounded-full border-[1.5px] border-dashed border-line-strong" />
      <div className="min-w-0 flex-1"><p className="text-[14px] font-semibold">No driver</p><p className="text-[12px] text-fg-muted">{car.company ? `Working for ${car.company}` : 'Waiting for a driver'}</p></div>
      {actions && <button type="button" onClick={actions.putOn} className="btn-secondary h-8 px-2.5 text-[12px] shrink-0"><UserPlus size={13} /> Put a driver on</button>}
    </div>
  );
  return (
    <div className="space-y-1.5">
      {car.drivers.map((d) => actions ? (
        <Popover key={d.id} placement="bottom-start" width={230}
          trigger={<button type="button" className="w-full flex items-center gap-2 rounded-lg -mx-1.5 px-1.5 py-1 hover:bg-hover text-left" aria-label={`${d.name}: replace or open`}><DriverLine d={d} /><ChevronDown size={15} className="text-fg-subtle shrink-0" /></button>}>
          {(close) => <div className="py-1">
            <MenuLabel>{d.name.split(' ')[0]} on {car.plate}</MenuLabel>
            <MenuItem icon={Repeat} label="Replace driver" onClick={() => { close(); actions.replace(d); }} />
            {actions.open && <MenuItem icon={ExternalLink} label="Open the driver" onClick={() => { close(); actions.open!(d); }} />}
          </div>}
        </Popover>
      ) : <div key={d.id} className="py-1"><DriverLine d={d} /></div>)}
    </div>
  );
}

// GEELY -> Geely; short names (BYD) stay as written.
const tidy = (w: string | null) => (w && w.length > 3 && w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w);
export const carName = (c: Car) => [tidy(c.make), tidy(c.model)].filter(Boolean).join(' ');

export default function CarCard({ car, onOpen, actions }: { car: Car; onOpen: () => void; actions?: DriverActions }) {
  const name = carName(car);
  return (
    <div className="group flex flex-col bg-surface border border-line rounded-[18px] overflow-hidden shadow-[0_1px_2px_rgba(23,38,58,.06),0_8px_24px_rgba(23,38,58,.06)] hover:shadow-[0_2px_4px_rgba(23,38,58,.08),0_14px_34px_rgba(23,38,58,.12)] hover:-translate-y-0.5 transition-all duration-200">
      <button type="button" onClick={onOpen} aria-label={`Open ${car.plate}${name ? `, ${name}` : ''}`} className="text-left block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
        <div className="relative">
          <CarPhoto url={car.photo_url} color={car.color} plate={car.plate} />
          <div className="absolute top-3 left-3"><StatePill car={car} /></div>
          <div className="absolute top-3 right-3"><FinesPill n={car.fines} /></div>
        </div>
        <div className="px-[18px] pt-4 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2.5">
            <Plate plate={car.plate} />
            <span className="text-[12px] text-fg-muted text-right leading-snug">{name || 'Make not given'}{car.year ? ` · ${car.year}` : ''}{car.color && <><br />{car.color.charAt(0).toUpperCase() + car.color.slice(1).toLowerCase()}</>}</span>
          </div>
          {cardState(car) === 'stopped' && car.idle_note && car.idle_reason !== 'other' && <p className="text-[12px] text-danger -mt-1.5 truncate" title={car.idle_note}>{car.idle_note}</p>}
        </div>
      </button>
      <div className="px-[18px] pt-3.5 pb-[18px] flex flex-col gap-3 flex-1">
        <div className="h-px bg-line-muted" />
        <CarDrivers car={car} actions={actions} />
        <p className="text-[12px] text-fg-muted mt-auto">Owner <span className="text-fg font-semibold">{car.owner ?? '—'}</span></p>
      </div>
    </div>
  );
}
