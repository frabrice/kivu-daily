import { Fragment, useMemo, useState } from 'react';
import { Car, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CarCard as CarT, cardState, CardState, useCarCards } from '../../lib/carCards';
import CarCard, { CarDrivers, CarPhoto, carName, DriverActions, FinesPill, Plate, StatePill } from '../../components/fleet/CarCard';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { canSeeDriverPayments, useFleetData } from '../../lib/fleet';
import { useAuth } from '../../lib/auth';
import { AssignDriverModal, RemoveDriverModal } from './FleetVehiclesPage';
import RenewContractDrawer from '../../components/fleet/RenewContractDrawer';
import type { CarCardDriver } from '../../lib/carCards';
import Modal from '../../components/Modal';
import { EmptyState, PageHeader } from '../../ui/kit';
import { usePeek } from '../../os/peek';
import { useAccess } from '../../os/access';
import { formatDateLabelSafe } from '../../lib/fleet';

type Filter = 'all' | 'working' | 'stopped' | 'no_driver';
const FILTERS: { key: Filter; label: string; has: (s: CardState) => boolean }[] = [
  { key: 'all', label: 'All', has: () => true },
  { key: 'working', label: 'Working', has: (s) => s === 'working' || s === 'company' },
  { key: 'stopped', label: 'Stopped', has: (s) => s === 'stopped' },
  { key: 'no_driver', label: 'No driver', has: (s) => s === 'no_driver' },
];
const ORDER: Record<CardState, number> = { working: 0, company: 1, stopped: 2, no_driver: 3 };

// Our cars (Administration, 21 Dec 2026): every car as a photo card, for
// everybody on the team. Fleet, IT and Finance open the full car page;
// everybody else sees the car's sheet.
export default function OurCarsPage() {
  const q = useCarCards();
  const peek = usePeek();
  const access = useAccess();
  const fullPage = access.in('fleet', 'it', 'finance');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<CarT | null>(null);
  const nav = useNavigate();
  // Changing the driver on a car: Fleet, Finance, Recovery and Administration (as taking a driver off).
  const canChange = access.isMd || access.in('fleet', 'finance') || access.grants.has('recovery');
  const [change, setChange] = useState<{ car: CarT; out: CarCardDriver | null } | null>(null);
  const actionsFor = (c: CarT): DriverActions | undefined => canChange ? {
    replace: (d) => setChange({ car: c, out: d }),
    putOn: () => setChange({ car: c, out: null }),
    open: fullPage ? (d) => nav(`/fleet/drivers/${d.id}`) : undefined,
  } : undefined;
  const cars = useMemo(() => q.data ?? [], [q.data]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    const f = FILTERS.find((x) => x.key === filter)!;
    return cars
      .filter((c) => f.has(cardState(c)))
      .filter((c) => !s || c.plate.toLowerCase().includes(s) || carName(c).toLowerCase().includes(s) || c.drivers.some((d) => d.name.toLowerCase().includes(s)) || (c.owner ?? '').toLowerCase().includes(s))
      .sort((a, b) => ORDER[cardState(a)] - ORDER[cardState(b)] || a.plate.localeCompare(b.plate));
  }, [cars, filter, search]);

  const open = (c: CarT) => (fullPage ? peek.open({ type: 'car', id: c.id, label: c.plate }) : setSheet(c));
  const online = cars.reduce((n, c) => n + c.drivers.filter((d) => d.online).length, 0);

  return (
    <div className="animate-fade-in">
      <PageHeader icon={Car} title="Our cars" subtitle={q.isLoading ? 'Loading…' : `${cars.length} cars · ${cars.filter((c) => FILTERS[1].has(cardState(c))).length} working · ${online} driver${online === 1 ? '' : 's'} online now`}
        actions={fullPage ? <Link to="/fleet/cars" className="btn-secondary">Table view</Link> : undefined} />

      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show cars by state">
          {FILTERS.map((f) => {
            const n = cars.filter((c) => f.has(cardState(c))).length;
            if (f.key !== 'all' && !n) return null;
            return (
              <button key={f.key} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
                className={`h-9 px-3.5 rounded-full border text-[13px] ${filter === f.key ? 'border-accent bg-accent-muted/50 font-semibold' : 'border-line hover:bg-hover'}`}>
                {f.label} · {n}
              </button>
            );
          })}
        </div>
        <label className="relative">
          <span className="sr-only">Search</span>
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Plate, car, driver or owner" className="input pl-8 w-full sm:w-64" />
        </label>
      </div>

      {q.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[370px] skeleton rounded-[18px]" />)}</div>
      ) : q.error ? (
        <EmptyState icon={Car} title="Could not load the cars" body={(q.error as Error).message} />
      ) : shown.length === 0 ? (
        <EmptyState icon={Car} title={search || filter !== 'all' ? 'No car matches.' : 'No cars yet.'} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">
          {shown.map((c) => <CarCard key={c.id} car={c} onOpen={() => open(c)} actions={actionsFor(c)} />)}
        </div>
      )}

      {sheet && <CarSheet car={sheet} onClose={() => setSheet(null)} />}
      {change && <ChangeDriver car={change.car} out={change.out} onClose={() => setChange(null)} onDone={() => { setChange(null); q.refetch(); }} />}
    </div>
  );
}

/** The car's sheet, for people who don't open the full car page: the card's facts, bigger. */
function CarSheet({ car, onClose }: { car: CarT; onClose: () => void }) {
  const name = carName(car);
  const rows: [string, string | null][] = [
    ['Car', [name, car.year].filter(Boolean).join(' · ') || null],
    ['Colour', car.color],
    ['Owner', car.owner],
    ['On the road since', car.on_road_since ? formatDateLabelSafe(car.on_road_since) : null],
    ['Stopped since', cardState(car) === 'stopped' && car.idle_since ? formatDateLabelSafe(car.idle_since) : null],
    ['Note', cardState(car) === 'stopped' ? car.idle_note : null],
    ['Working for', car.company],
  ];
  return (
    <Modal open onClose={onClose} title={car.plate} subtitle={name || undefined} maxWidth="max-w-lg">
      <div className="space-y-5">
        <div className="relative rounded-[18px] overflow-hidden border border-line">
          <CarPhoto url={car.photo_url} color={car.color} plate={car.plate} className="h-[280px]" />
          <div className="absolute top-3 left-3"><StatePill car={car} /></div>
          <div className="absolute top-3 right-3"><FinesPill n={car.fines} /></div>
        </div>
        <Plate plate={car.plate} big />
        <div>
          <h3 className="text-small font-semibold text-fg-muted mb-2">{car.drivers.length > 1 ? 'Drivers' : 'Driver'}</h3>
          <CarDrivers car={car} />
        </div>
        <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-body">
          {rows.filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt className="text-fg-muted">{k}</dt><dd className="font-medium">{v}</dd></Fragment>)}
        </dl>
      </div>
    </Modal>
  );
}

/** Replace the driver on a car, or put one on an empty car: the same steps as
 *  Fleet › Cars. First the driver who leaves (last day, why), then the new
 *  one, from everyone in Kivu Daily; a past driver starts a new contract. */
function ChangeDriver({ car, out, onClose, onDone }: { car: CarT; out: CarCardDriver | null; onClose: () => void; onDone: () => void }) {
  const fleet = useFleetData();
  const { profile } = useAuth();
  const qc = useQueryClient();
  const [step, setStep] = useState<'off' | 'on' | 'renew'>(out ? 'off' : 'on');
  const [renew, setRenew] = useState<string | null>(null);
  const vehicle = fleet.vehicles.find((v) => v.id === car.id);
  const leaving = out ? fleet.drivers.find((d) => d.id === out.id) : null;
  const refresh = () => { fleet.reload(); qc.invalidateQueries({ queryKey: ['fleet-car-cards'] }); qc.invalidateQueries({ queryKey: ['car-driver-history'] }); qc.invalidateQueries({ queryKey: ['car-since'] }); };
  if (fleet.loading || !vehicle) return <Modal open onClose={onClose} title={`Drivers on ${car.plate}`}><p className="text-body text-fg-muted py-6 text-center">Loading every driver…</p></Modal>;
  if (step === 'off' && leaving) return (
    <RemoveDriverModal driver={leaving} car={vehicle} since={leaving.start_date} showMoney={canSeeDriverPayments(profile)}
      onClose={onClose} onDone={() => { refresh(); setStep('on'); }} />
  );
  if (step === 'renew' && renew) {
    const d = fleet.drivers.find((x) => x.id === renew)!;
    return <RenewContractDrawer driver={d} drivers={fleet.drivers} vehicles={fleet.vehicles} deposits={fleet.deposits} contractEvents={fleet.contractEvents} initialVehicleId={car.id}
      onClose={onClose} onSaved={() => { refresh(); onDone(); }} />;
  }
  return (
    <AssignDriverModal car={vehicle} drivers={fleet.drivers} vehicles={fleet.vehicles}
      onClose={() => { if (out) refresh(); onClose(); }} onDone={() => { refresh(); onDone(); }}
      onRenew={(d) => { setRenew(d.id); setStep('renew'); }} />
  );
}
