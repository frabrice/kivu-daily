import type { StyleSpecification } from 'maplibre-gl';
import base from './kigaliStyle.json';

// The map's own two looks, night and white, on the free OpenFreeMap drawing of
// OpenStreetMap: everything is quiet so the cars are the only strong colour.
type Look = Record<'ground' | 'homes' | 'green' | 'water' | 'building' | 'edge' | 'road' | 'street' | 'path' | 'far' | 'line' | 'text' | 'street_text' | 'halo', string>;
const WHITE: Look = {
  ground: '#FFFFFF', homes: '#F8FAFA', green: '#DFF0DE', water: '#BFDDF3', building: '#F2F4F6', edge: '#BFC9D3', road: '#F3F5F7', street: '#DCE2E8', path: '#E9EDF0', far: '#CBD3DB', line: '#B9C3CD',
  text: '#4A5668', street_text: '#6B7788', halo: '#FFFFFF',
};
const NIGHT: Look = {
  ground: '#0A101A', homes: '#0D1521', green: '#10241F', water: '#14304B', building: '#101A28', edge: '#33445B', road: '#1C293B', street: '#1D2A3C', path: '#152030', far: '#2A3A50', line: '#33445B',
  text: '#A9B8CB', street_text: '#7D8FA6', halo: '#0A101A',
};

export function mapStyle(dark: boolean): StyleSpecification {
  const c = dark ? NIGHT : WHITE;
  const s = structuredClone(base) as unknown as StyleSpecification;
  for (const l of s.layers) {
    const p = (l.paint ?? {}) as Record<string, unknown>;
    const id = l.id;
    if (l.type === 'background') p['background-color'] = c.ground;
    else if (l.type === 'fill') {
      p['fill-color'] = /park|wood/.test(id) ? c.green : id === 'water' ? c.water : id === 'building' ? c.building : /residential/.test(id) ? c.homes : /aeroway/.test(id) ? c.road : c.ground;
      if ('fill-outline-color' in p) p['fill-outline-color'] = c.street;
    } else if (l.type === 'line') {
      p['line-color'] = /waterway/.test(id) ? c.water : /casing/.test(id) ? c.edge : /inner|runway/.test(id) ? c.road : /subtle/.test(id) ? c.far : /minor|taxiway/.test(id) ? c.street : /path/.test(id) ? c.path : /boundary/.test(id) ? c.line : c.ground;
    } else if (l.type === 'symbol') {
      p['text-color'] = /highway/.test(id) ? c.street_text : c.text;
      p['text-halo-color'] = c.halo;
    }
    (l as { paint?: unknown }).paint = p;
  }
  return s;
}
