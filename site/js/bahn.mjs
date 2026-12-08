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

// Erde heliozentrisch zur Zeit t (three-Achsen), ekliptikal J2000 wie die GMN-Bahnen.
// sonnenpunkt().L gilt für das Äquinoktium DES DATUMS; zurück auf J2000 muss die Präzession (1,397° je Jahrhundert,
// 2026 ≈ 0,38° ≈ 9 Stunden Erdlauf) abgezogen werden. Gemessen 08.12.: ohne diese Korrektur lag der Bahnknoten der
// 2.494 Staubbahnen im Median 0,369° neben der Erde — genau dieser Betrag.
export const praezession = t => 1.396971 * tage(t) / 36525; // Grad seit J2000
export function erdeOrt(t) {
  const s = sonnenpunkt(t), l = (s.L + 180 - praezession(t)) * RAD;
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
// Offene Bahnen (e ≥ 1): „mittlere Anomalie“ als Zeitmaß, damit der Lichtpunkt auch dort nach Kepler läuft
// (schnell nahe der Sonne, langsam draußen). Hyperbel: M = e·sinh H − H; Parabel (e = 1): Barker, M = D + D³/3 mit D = tan(ν/2).
// Einheit: Bogenmaß, nur Verhältnisse werden gebraucht.
export function mOffenAusNu(e, nugrad) {
  const n = nugrad * RAD;
  if (Math.abs(e - 1) < 1e-6) { const D = Math.tan(n / 2); return D + D ** 3 / 3; }
  const H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(n / 2));
  return e * Math.sinh(H) - H;
}
export function nuOffenAusM(e, M) {
  if (Math.abs(e - 1) < 1e-6) { // Barker: D³ + 3D − 3M = 0 (Cardano)
    const w = Math.cbrt(1.5 * M + Math.sqrt(2.25 * M * M + 1));
    return 2 * Math.atan(w - 1 / w) / RAD;
  }
  let H = Math.asinh(M / e);
  for (let k = 0; k < 60; k++) { const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1); H -= d; if (Math.abs(d) < 1e-12) break; }
  return 2 * Math.atan(Math.sqrt((e + 1) / (e - 1)) * Math.tanh(H / 2)) / RAD;
}

// Wo traf das Staubkorn die Erde? Wahre Anomalie (Grad) des Bahnpunkts, der der Erde am nächsten liegt.
// Nicht nur die Knoten: bei fast flachen Bahnen liegt der nähere Knoten bis 0,07 AE weg (Prüffund 08.12.: 8 von 1.702
// Körnern flogen sonst rückwärts durch die Erde). Grobe Abtastung, dann Feinsuche.
export function treffNu(b, erde) {
  const d = nu => { const o = ortBeiNu(b, nu); return o.every(Number.isFinite) ? Math.hypot(o[0] - erde[0], o[1] - erde[1], o[2] - erde[2]) : Infinity; };
  const grenze = b.e < 1 ? 180 : Math.acos(-1 / b.e) / RAD - 0.01; // offene Bahn: nur der gültige Ast
  let best = 0, bd = Infinity;
  for (let k = 0; k <= 1440; k++) { const nu = -grenze + 2 * grenze * k / 1440, x = d(nu); if (x < bd) { bd = x; best = nu; } }
  for (let s = 2 * grenze / 1440; s > 1e-7; s /= 2) for (const nu of [best - s, best + s]) { const x = d(nu); if (x < bd) { bd = x; best = nu; } }
  return best;
}

// Planeten: Keplersche Elemente J2000 mit Änderung je Jahrhundert, E. M. Standish (JPL), Tabelle 1 (gültig 1800–2050).
// Je Planet: [a, e, I, L, Perihellänge ϖ, Knotenlänge Ω] und darunter die Raten pro Julianischem Jahrhundert.
// Gegenprobe 07.12.2026 gegen JPL Horizons: Abweichung der Länge ≤ 0,05° (ohne Raten waren es bis 0,32° bei Jupiter).
export const PLANETEN = [
  { name: 'Merkur', el: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
    rate: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] },
  { name: 'Venus', el: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
    rate: [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418] },
  { name: 'Erde', el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
    rate: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0] },
  { name: 'Mars', el: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    rate: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] },
  { name: 'Jupiter', el: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    rate: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106] },
  { name: 'Saturn', el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    rate: [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794] },
  { name: 'Uranus', el: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503],
    rate: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589] },
  { name: 'Neptun', el: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    rate: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.01005647] },
].map(p => ({ ...p, a: p.el[0] }));
// Elemente zur Zeit t (ms). Zeitskala UTC statt TDB: 69 s Unterschied, für die Darstellung bedeutungslos.
export function planetElemente(p, t) {
  const T = tage(t) / 36525, [a, e, i, L, w, O] = p.el.map((x, k) => x + p.rate[k] * T);
  return { a, e, i, L, w, O };
}
export const planetBahn = (p, t = Date.UTC(2000, 0, 1, 12)) => {
  const x = planetElemente(p, t);
  return { e: x.e, i: x.i, peri: x.w - x.O, node: x.O, q: x.a * (1 - x.e), a: x.a };
};
export function planetOrt(p, t) {
  const x = planetElemente(p, t);
  return ortBeiNu(planetBahn(p, t), nuAusM(x.e, x.L - x.w));
}

// Ort eines Kometen/Asteroiden aus JPL-Elementen mit Perihelzeit tp (Julianisches Datum) zur Zeit t
export function koerperOrt(k, t) {
  if (!(k.e < 1) || !k.a || !k.tp) return null;
  const n = 0.9856076686 / k.a ** 1.5, jd = t / 86400000 + 2440587.5;
  return ortBeiNu(k, nuAusM(k.e, n * (jd - k.tp)));
}

export const umlaufJahre = a => a > 0 ? a ** 1.5 : null;

// ---------- Reise: Staubkorn rückwärts durch die Zeit (alles in einer Welt: Erde, Mond, Bahn) ----------
export const AE_KM = 149597870.7, ERDE_R = 6371 / AE_KM, MOND_R = 1737.4 / AE_KM;
const GAUSS = 0.01720209895; // Gaußsche Gravitationskonstante (AE^1,5 / Tag)

// Drehung der Erde zur Zeit t: Sternzeit (Grad) und Schiefe der Ekliptik (Grad). Erdkugel in three-Achsen
// (y = Nord, Länge 0 = +x) wird mit rotation.set(-ε, Sternzeit, 0) (Reihenfolge XYZ) in ekliptikale three-Achsen gedreht.
export function erdDrehung(t) {
  const d = tage(t);
  return { stern: ((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360, eps: 23.439 - 0.00000036 * d };
}
// Ort auf der Erde (Breite, Länge, Höhe km) → heliozentrisch-ekliptikal (three-Achsen, AE)
export function geoZuHelio(lat, lon, hKm, t) {
  const { stern, eps } = erdDrehung(t);
  const r = (6371 + hKm) / AE_KM;
  const [x, y, z] = vektor(lat, lon + stern, r);           // äquatorial, three-Achsen (y = Himmelsnord)
  const e = eps * RAD;                                       // Drehung um X um −ε
  const Y = y * Math.cos(e) + z * Math.sin(e), Z = -y * Math.sin(e) + z * Math.cos(e);
  // Äquinoktium des Datums → J2000 (wie erdeOrt): um die Ekliptik-Achse um −Präzession drehen
  const p = -praezession(t) * RAD, X2 = x * Math.cos(p) + Z * Math.sin(p), Z2 = -x * Math.sin(p) + Z * Math.cos(p);
  const E = erdeOrt(t);
  return [E[0] + X2, E[1] + Y, E[2] + Z2];
}
// Mond geozentrisch (three-Achsen, AE). Kurzformel Astronomical Almanac (~0,3°, ~500 km) — reicht fürs Bild.
export function mondGeo(t) {
  const d = tage(t);
  const L = 218.316 + 13.176396 * d, Mm = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.229350 * d) * RAD;
  const lam = (L + 6.289 * Math.sin(Mm)) * RAD, bet = 5.128 * Math.sin(F) * RAD;
  const r = (385001 - 20905 * Math.cos(Mm)) / AE_KM;
  const x = r * Math.cos(bet) * Math.cos(lam), y = r * Math.cos(bet) * Math.sin(lam), z = r * Math.sin(bet);
  return [x, z, -y];
}

// Bahn als Zeitfahrplan: Ort des Staubkorns τ Tage VOR dem Treffen. Ellipse: mittlere Anomalie in Grad,
// offen: hyperbolisch/parabolisch in Bogenmaß — jeweils mit der echten mittleren Bewegung (Kepler).
export function fahrplan(b, erde) {
  const nuT = treffNu(b, erde), offen = !(b.e < 1);
  if (!offen) {
    const a = b.q / (1 - b.e), n = 0.9856076686 / a ** 1.5;
    const m0 = ((mAusNu(b.e, nuT) % 360) + 540) % 360 - 180;
    return { offen, nuT, n, m0, ende: (m0 + 180) / n, // rückwärts bis zum sonnenfernsten Punkt
      ort: tau => ortBeiNu(b, nuAusM(b.e, m0 - n * tau)) };
  }
  const n = Math.abs(b.e - 1) < 1e-6 ? GAUSS / Math.sqrt(2 * b.q ** 3) : GAUSS / Math.sqrt((b.q / (b.e - 1)) ** 3);
  const nuMax = Math.acos(Math.max(-1, Math.min(1, (b.q * (1 + b.e) / 8 - 1) / b.e))) / RAD; // bis 8 AE
  const m0 = mOffenAusNu(b.e, nuT), m1 = mOffenAusNu(b.e, -nuMax);
  return { offen, nuT, n, m0, ende: Math.max(0, (m0 - m1) / n),
    ort: tau => ortBeiNu(b, Math.max(-nuMax, nuOffenAusM(b.e, m0 - n * tau))) };
}
