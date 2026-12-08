// Himmelsrechnung für „Sternenstaub“. Reine Rechnung, im Browser und in node testbar.
// Koordinaten: Erdkugel wie three.js-Kugel mit Equirect-Textur (y = Nord, Länge 0 = +x, 90° Ost = -z).
// Sonnensystem: heliozentrisch-ekliptikal J2000, 1 Einheit = 1 AE, three-Achsen X = x, Y = z (ekl. Nord), Z = -y.
const RAD = Math.PI / 180;
const tage = t => t / 86400000 + 2440587.5 - 2451545.0; // Tage seit J2000

// Unterpunkt der Sonne (Breite/Länge in Grad) zur Zeit t (ms). Näherung Astronomical Almanac, ~0,01°.
export function sonnenpunkt(t) {
  const d = tage(t);
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const dek = Math.asin(Math.sin(e) * Math.sin(L)) / RAD;
  const gmst = 280.46061837 + 360.98564736629 * d;
  const lon = ((ra - gmst) % 360 + 540) % 360 - 180;
  return { lat: dek, lon, L: L / RAD, r: 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g) };
}

export function vektor(lat, lon, r = 1) {
  const la = lat * RAD, lo = lon * RAD;
  return [r * Math.cos(la) * Math.cos(lo), r * Math.sin(la), -r * Math.cos(la) * Math.sin(lo)];
}

// Erde heliozentrisch zur Zeit t (three-Achsen)
export function erdeOrt(t) {
  const s = sonnenpunkt(t), l = (s.L + 180) * RAD;
  return [s.r * Math.cos(l), 0, -s.r * Math.sin(l)];
}

// Ort auf einer Kegelschnittbahn bei wahrer Anomalie nu (Grad). b = {e, i, peri, node, q}
export function ortBeiNu(b, nu) {
  const e = b.e, p = b.q * (1 + e);
  const r = p / (1 + e * Math.cos(nu * RAD));
  const u = (b.peri + nu) * RAD, O = b.node * RAD, I = b.i * RAD;
  const x = r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * Math.cos(I));
  const y = r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * Math.cos(I));
  const z = r * Math.sin(u) * Math.sin(I);
  return [x, z, -y];
}

// Kepler: mittlere -> wahre Anomalie (Grad), nur Ellipse
export function nuAusM(e, Mgrad) {
  let M = ((Mgrad % 360) + 540) % 360 - 180; M *= RAD;
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let k = 0; k < 50; k++) { const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-10) break; }
  return 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)) / RAD;
}
export function mAusNu(e, nugrad) {
  const n = nugrad * RAD, E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(n / 2), Math.sqrt(1 + e) * Math.cos(n / 2));
  return (E - e * Math.sin(E)) / RAD;
}

// An welchem Knoten traf das Staubkorn die Erde? Liefert wahre Anomalie (Grad) des Knotens, der näher an der Erde liegt.
export function treffNu(b, erde) {
  let best = null;
  for (const nu of [-b.peri, 180 - b.peri]) {
    const o = ortBeiNu(b, nu); if (!o.every(Number.isFinite)) continue;
    const d = Math.hypot(o[0] - erde[0], o[1] - erde[1], o[2] - erde[2]);
    if (!best || d < best.d) best = { nu, d };
  }
  return best ? best.nu : 0;
}

// Planeten: mittlere Bahnelemente J2000 (Standish), Länge L und Perihellänge w in Grad
export const PLANETEN = [
  { name: 'Merkur', a: 0.38710, e: 0.20563, i: 7.005, L: 252.25, w: 77.46, O: 48.33 },
  { name: 'Venus', a: 0.72333, e: 0.00677, i: 3.39, L: 181.98, w: 131.60, O: 76.68 },
  { name: 'Erde', a: 1.00000, e: 0.01671, i: 0.0, L: 100.46, w: 102.94, O: 0 },
  { name: 'Mars', a: 1.52371, e: 0.09339, i: 1.85, L: -4.55, w: -23.94, O: 49.56 },
  { name: 'Jupiter', a: 5.2029, e: 0.0484, i: 1.30, L: 34.40, w: 14.73, O: 100.47 },
  { name: 'Saturn', a: 9.5367, e: 0.0539, i: 2.49, L: 49.94, w: 92.60, O: 113.66 },
  { name: 'Uranus', a: 19.189, e: 0.0473, i: 0.77, L: 313.24, w: 170.95, O: 74.02 },
  { name: 'Neptun', a: 30.0699, e: 0.0086, i: 1.77, L: -55.12, w: 44.96, O: 131.78 },
];
export const planetBahn = p => ({ e: p.e, i: p.i, peri: p.w - p.O, node: p.O, q: p.a * (1 - p.e), a: p.a });
export function planetOrt(p, t) {
  const n = 0.9856076686 / p.a ** 1.5, M = p.L + n * tage(t) - p.w;
  return ortBeiNu(planetBahn(p), nuAusM(p.e, M));
}

// Ort eines Kometen/Asteroiden aus JPL-Elementen mit Perihelzeit tp (Julianisches Datum) zur Zeit t
export function koerperOrt(k, t) {
  if (!(k.e < 1) || !k.a || !k.tp) return null;
  const n = 0.9856076686 / k.a ** 1.5, jd = t / 86400000 + 2440587.5;
  return ortBeiNu(k, nuAusM(k.e, n * (jd - k.tp)));
}

export const umlaufJahre = a => a > 0 ? a ** 1.5 : null;
