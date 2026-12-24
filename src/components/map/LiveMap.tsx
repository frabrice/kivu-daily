import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '@maplibre/maplibre-gl-leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mapStyle } from './mapStyle';
import { CAR_STATE, CarState, LiveCar } from '../../lib/liveMap';

// Kigali and its cars, seen from above. The cars turn the way they drive and
// glide to their new place at each refresh.
export const KIGALI = L.latLngBounds([-2.035, 29.985], [-1.875, 30.19]);
const VIEW = L.latLngBounds([-1.976, 30.046], [-1.926, 30.12]); // the city itself, what the map opens on
const RWANDA = L.latLngBounds([-3.1, 28.5], [-0.8, 31.2]);

const carSvg = (color: string, size: number) => `<svg width="${size}" height="${size * 2}" viewBox="0 0 20 40" aria-hidden="true">
<rect x="1.5" y="1.5" width="17" height="37" rx="6.5" fill="${color}" stroke="#fff" stroke-width="2"/>
<path d="M4.5 13.5 Q10 9.5 15.5 13.5 L14.3 18 H5.7 Z" fill="#fff" fill-opacity=".88"/>
<path d="M5.7 30 H14.3 L15.2 33.5 Q10 35.5 4.8 33.5 Z" fill="#fff" fill-opacity=".7"/>
<rect x="4" y="3.6" width="3.4" height="2" rx="1" fill="#fff" fill-opacity=".95"/><rect x="12.6" y="3.6" width="3.4" height="2" rx="1" fill="#fff" fill-opacity=".95"/></svg>`;
const SIZE: Record<CarState, number> = { trip: 19, online: 19, offline: 14 };
const icon = (c: LiveCar, turn: number, chosen: boolean) => L.divIcon({
  className: 'live-car', iconSize: [38, 38], iconAnchor: [19, 19],
  html: `<div class="live-car-body${chosen ? ' is-chosen' : ''}${c.state === 'offline' ? ' is-off' : ''}" style="transform:rotate(${turn}deg)">${carSvg(CAR_STATE[c.state].color, SIZE[c.state])}</div>`,
});
/** Kigali in the part of the map the card leaves free. */
const room = (m: L.Map): L.FitBoundsOptions => (m.getSize().x >= 768 ? { paddingTopLeft: [384, 64], paddingBottomRight: [16, 80] } : { paddingTopLeft: [0, 110], paddingBottomRight: [0, 90] });
/** The way from one place to another, in degrees from north. */
const wayOf = (a: L.LatLng, b: L.LatLng) => (Math.atan2((b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI;

/** Our own map; if it can't be drawn (old computer, the map service is down), the plain
 *  OpenStreetMap pictures. When only the internet dropped, it draws again once it is back. */
function ground(m: L.Map, first: boolean) {
  let dark = first, own: L.MaplibreGL | null = null, pictures: L.TileLayer | null = null, broken = false;
  const plain = () => {
    own?.remove();
    own = null;
    pictures ??= L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'live-tiles', attribution: '&copy; OpenStreetMap' }).addTo(m);
  };
  const draw = () => {
    broken = false;
    own?.remove();
    pictures?.remove();
    own = pictures = null;
    try {
      const mine = own = L.maplibreGL({ style: mapStyle(dark), attributionControl: { customAttribution: 'OpenFreeMap &copy; OpenMapTiles, data from &copy; OpenStreetMap' } }).addTo(m);
      let ready = false, missed = 0;
      const gl = mine.getMaplibreMap();
      gl.once('load', () => { ready = missed < 4; });
      gl.on('error', (e) => {
        const at = e as unknown as { sourceId?: string; tile?: unknown };
        if (!at.sourceId || own !== mine) return;
        broken = true;
        if (ready || !navigator.onLine) return;
        if (!at.tile || ++missed >= 4) window.setTimeout(() => { if (own === mine && navigator.onLine) plain(); });
      });
    } catch { plain(); }
  };
  const back = () => { if (broken) draw(); };
  draw();
  window.addEventListener('online', back);
  return {
    look: (d: boolean) => { dark = d; own?.getMaplibreMap().setStyle(mapStyle(d)); },
    stop: () => window.removeEventListener('online', back),
  };
}

export default function LiveMap({ cars, dark, shown, chosen, onChoose, home, find }: {
  cars: LiveCar[]; dark: boolean; shown: Set<CarState>; chosen: number | null; onChoose: (id: number | null) => void;
  home: number; // changes when the person asks for Kigali again
  find: number | null; // a car to go to
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const own = useRef<ReturnType<typeof ground> | null>(null);
  const look = useRef(dark);
  const marks = useRef(new Map<number, { m: L.Marker; turn: number; key: string }>());
  const choose = useRef(onChoose);
  choose.current = onChoose;

  useEffect(() => {
    if (!box.current || map.current) return;
    const known = marks.current;
    const m = L.map(box.current, { zoomControl: false, maxBounds: RWANDA, maxBoundsViscosity: 0.8, minZoom: 9, maxZoom: 19, zoomSnap: 0.25 }).fitBounds(VIEW);
    m.fitBounds(VIEW, { ...room(m), animate: false });
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    own.current = ground(m, look.current);
    // Closer in, the cars grow; far out they shrink so they don't cover the city.
    const grow = () => m.getContainer().style.setProperty('--car', String(Math.min(1.8, Math.max(0.6, 1 + (m.getZoom() - 13) * 0.22))));
    m.on('zoomend', grow);
    grow();
    m.on('click', () => choose.current(null));
    map.current = m;
    // Coming from another page the space is still settling: look at the city again until it has, unless the person already moved the map.
    const born = performance.now();
    let moved = false;
    const hold = () => { moved = true; };
    box.current.addEventListener('pointerdown', hold);
    box.current.addEventListener('wheel', hold, { passive: true });
    const ro = new ResizeObserver(() => {
      m.invalidateSize();
      if (!moved && performance.now() - born < 2000) m.fitBounds(VIEW, { ...room(m), animate: false });
    });
    ro.observe(box.current);
    return () => { ro.disconnect(); own.current?.stop(); m.remove(); map.current = null; own.current = null; known.clear(); };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const keep = new Set<number>();
    m.getContainer().classList.add('cars-moving');
    for (const c of cars) {
      if (c.lat === null || c.lng === null || !shown.has(c.state)) continue;
      keep.add(c.id);
      const to = L.latLng(c.lat, c.lng);
      const old = marks.current.get(c.id);
      // The app may not say which way a car faces: then it is the way it last drove (parked cars keep an angle of their own).
      const moved = old && old.m.getLatLng().distanceTo(to) > 15;
      const turn = Math.round(c.heading ?? (moved ? wayOf(old.m.getLatLng(), to) : old?.turn ?? (c.id * 47) % 360));
      const key = `${c.state}|${turn}|${c.id === chosen}|${c.name}|${c.plate}`;
      const z = c.id === chosen ? 3000 : c.state === 'trip' ? 2000 : c.state === 'online' ? 1000 : 0;
      if (old) {
        if (moved || !old.m.getLatLng().equals(to)) old.m.setLatLng(to);
        if (old.key !== key) { old.m.setIcon(icon(c, turn, c.id === chosen)); old.m.setZIndexOffset(z); }
        marks.current.set(c.id, { m: old.m, turn, key });
      } else {
        const label = document.createElement('span');
        label.textContent = `${c.name}${c.plate ? `, ${c.plate}` : ''}`;
        const mk = L.marker(to, { icon: icon(c, turn, c.id === chosen), zIndexOffset: z, alt: `${c.name}, ${CAR_STATE[c.state].label}`, keyboard: c.state !== 'offline' })
          .bindTooltip(label, { direction: 'top', offset: [0, -16] }).on('click', () => choose.current(c.id)).addTo(m);
        marks.current.set(c.id, { m: mk, turn, key });
      }
    }
    for (const [id, x] of marks.current) if (!keep.has(id)) { x.m.remove(); marks.current.delete(id); }
    const t = window.setTimeout(() => m.getContainer().classList.remove('cars-moving'), 1200);
    return () => window.clearTimeout(t);
  }, [cars, shown, chosen]);

  // The sun or moon button: the same map in its other look.
  useEffect(() => {
    if (look.current === dark) return;
    look.current = dark;
    own.current?.look(dark);
  }, [dark]);
  useEffect(() => { if (home && map.current) map.current.flyToBounds(VIEW, { ...room(map.current), duration: 0.8 }); }, [home]);
  useEffect(() => {
    const at = find === null ? null : marks.current.get(find)?.m.getLatLng();
    if (at) map.current?.flyTo(at, Math.max(map.current.getZoom(), 15), { duration: 0.8 });
  }, [find]);

  return <div ref={box} role="region" aria-label="Live map of the drivers" className="cars-map absolute inset-0 isolate z-0 [&_img]:!max-w-none [&_img]:!max-h-none" />;
}
