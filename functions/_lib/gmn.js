// Gemeinsamer Leser für die GMN-Bahndaten (Global Meteor Network, CC BY 4.0).
// EINE Quelle für beide Wege: Pages Function (/api/schnuppen) und Notfall-Kopie (werkzeug/notfall.mjs).
// Holt nur Kopf (Spaltennamen) + Dateiende per Range-Abruf, nimmt die letzten 24 h DER DATEN
// (nicht der Uhr: GMN rechnet etwa einen Tag nach) und gibt kompakte Zeilen zurück.

export const QUELLE = 'https://globalmeteornetwork.org/data/traj_summary_data/monthly/';
const UA = { 'User-Agent': 'sternenstaub-seite (Meteor-Karte, Zwischenspeicher 30 min)' };
const ENDE_BYTES = 4_500_000; // ~1 MB je 1.000 Bahnen; reicht das nicht bis 24 h zurück, wird stückweise nach vorn nachgeladen
const STUECK = 3_000_000, MAX_STUECKE = 6; // Obergrenze ~22 MB je Datei (Geminiden-Spitze ~6.000/Tag ≈ 6 MB)

// Felder der Ausgabe (Reihenfolge = Spalten in "z")
export const FELDER = ['t', 'code', 'latB', 'lonB', 'hB', 'latE', 'lonE', 'hE', 'vg', 'mag', 'masse', 'dauer',
  'a', 'e', 'i', 'peri', 'node', 'q', 'stat', 'laender'];

const monatsName = (j, m) => `traj_summary_monthly_${j}${String(m).padStart(2, '0')}.txt`;

function spalten(kopf) {
  const z = kopf.split(/\r?\n\r?/).filter(l => l.startsWith('#')); // GMN trennt Zeilen mit "\n\r"
  const h1 = z[1].slice(1).split(';').map(s => s.trim());
  const h2 = z[2].slice(1).split(';').map(s => s.trim());
  const finde = (a, b) => {
    const i = h1.findIndex((x, k) => x === a && (b === undefined || h2[k] === b));
    if (i < 0) throw new Error('Spalte fehlt: ' + a + (b ? ' ' + b : ''));
    return i;
  };
  return {
    utc: finde('Beginning', 'UTC Time'), code: finde('IAU', 'code'),
    latB: finde('LatBeg'), lonB: finde('LonBeg'), hB: finde('HtBeg'),
    latE: finde('LatEnd'), lonE: finde('LonEnd'), hE: finde('HtEnd'),
    vg: finde('Vgeo'), mag: finde('Peak', 'AbsMag'), masse: finde('Mass kg'), dauer: finde('Duration'),
    a: finde('a'), e: finde('e'), i: finde('i'), peri: finde('peri'), node: finde('node'), q: finde('q'),
    stat: finde('Num'), stationen: finde('Participating'),
  };
}

const zahl = (s, st) => { const v = parseFloat(s); return Number.isFinite(v) ? +v.toFixed(st) : null; };

async function holeText(url, range) {
  const r = await fetch(url, { headers: { ...UA, Range: range } });
  if (r.status === 404) return null;
  if (!(r.ok || r.status === 206)) throw new Error('GMN HTTP ' + r.status);
  const cr = (r.headers.get('Content-Range') || '').match(/bytes (\d+)-(\d+)\/(\d+)/);
  return { text: await r.text(), ganz: r.status === 200, start: cr ? +cr[1] : 0, gesamt: cr ? +cr[3] : null };
}

const zeitVon = (l, sp) => {
  if (!l || l[0] === '#') return NaN;
  const f = l.split(';'); if (f.length <= sp.utc) return NaN;
  return Date.parse(f[sp.utc].trim().slice(0, 19).replace(' ', 'T') + 'Z');
};

// Liest das Ende einer Monatsdatei: Kopf (Spaltennamen) + letzte ENDE_BYTES
async function leseMonat(j, m) {
  const url = QUELLE + monatsName(j, m);
  const kopf = await holeText(url, 'bytes=0-8000');
  if (!kopf) return null;
  const sp = spalten(kopf.text);
  const ende = await holeText(url, `bytes=-${ENDE_BYTES}`);
  if (!ende) return null;
  const st = { url, sp, text: ende.text, start: ende.ganz ? 0 : ende.start, stuecke: 0 };
  zerlege(st);
  return st;
}
function zerlege(st) {
  st.zeilen = st.text.split(/\r?\n\r?/); // GMN trennt Zeilen mit "\n\r"
  st.vollstaendig = st.start === 0;
  if (!st.vollstaendig) st.zeilen.shift(); // erste Zeile ist angeschnitten
}
// älteste Zeit im geladenen Stück
function aeltesteZeit(st) {
  for (const l of st.zeilen) { const t = zeitVon(l, st.sp); if (Number.isFinite(t)) return t; }
  return Infinity;
}
// Lädt weiter nach vorn, bis das Stück vor "ab" beginnt oder der Dateianfang erreicht ist
async function reicheBis(st, ab) {
  while (!st.vollstaendig && st.stuecke < MAX_STUECKE && aeltesteZeit(st) > ab) {
    const von = Math.max(0, st.start - STUECK);
    const s = await holeText(st.url, `bytes=${von}-${st.start - 1}`);
    if (!s) break;
    st.text = s.text + st.text; st.start = von; st.stuecke++;
    zerlege(st);
  }
}

function wandle(roh, sp, ab) {
  const aus = [];
  let erste = Infinity;
  for (let k = roh.length - 1; k >= 0; k--) {
    const l = roh[k];
    if (!l || l[0] === '#') continue;
    const f = l.split(';');
    if (f.length <= sp.stationen) continue;
    const t = Date.parse(f[sp.utc].trim().slice(0, 19).replace(' ', 'T') + 'Z');
    if (!Number.isFinite(t)) continue;
    erste = Math.min(erste, t);
    if (t < ab) break; // Datei ist zeitlich sortiert
    const code = f[sp.code].trim();
    const laender = [...new Set(f[sp.stationen].trim().split(',').map(s => s.trim().slice(0, 2)).filter(Boolean))].join(',');
    aus.push([Math.round(t / 1000), code === '...' ? '' : code,
      zahl(f[sp.latB], 3), zahl(f[sp.lonB], 3), zahl(f[sp.hB], 1), zahl(f[sp.latE], 3), zahl(f[sp.lonE], 3), zahl(f[sp.hE], 1),
      zahl(f[sp.vg], 1), zahl(f[sp.mag], 1), (v => Number.isFinite(v) ? +v.toPrecision(2) : null)(parseFloat(f[sp.masse])),
      zahl(f[sp.dauer], 2),
      zahl(f[sp.a], 3), zahl(f[sp.e], 4), zahl(f[sp.i], 2), zahl(f[sp.peri], 2), zahl(f[sp.node], 2), zahl(f[sp.q], 4),
      parseInt(f[sp.stat], 10) || null, laender]);
  }
  return { aus, erste };
}

// Hauptfunktion: die letzten 24 h DER DATEN (GMN rechnet etwa einen Tag nach)
export async function schnuppen(jetzt = new Date()) {
  let j = jetzt.getUTCFullYear(), m = jetzt.getUTCMonth() + 1;
  const vorher = (jj, mm) => (mm > 1 ? [jj, mm - 1] : [jj - 1, 12]);
  const neuesteZeit = st => { for (let k = st.zeilen.length - 1; k >= 0; k--) { const t = zeitVon(st.zeilen[k], st.sp); if (Number.isFinite(t)) return t; } return -Infinity; };

  let akt = await leseMonat(j, m);
  // neue Monatsdatei gibt es noch nicht oder sie hat noch keine Datenzeile → Vormonat
  if (!akt || !Number.isFinite(neuesteZeit(akt))) { [j, m] = vorher(j, m); akt = await leseMonat(j, m); }
  if (!akt) throw new Error('keine GMN-Monatsdatei');
  const neueste = neuesteZeit(akt);
  if (!Number.isFinite(neueste)) throw new Error('GMN-Datei ohne Datenzeile');

  const ab = neueste - 24 * 3600 * 1000;
  await reicheBis(akt, ab);
  let { aus, erste } = wandle(akt.zeilen, akt.sp, ab);

  // Monatsanfang: Rest aus dem Vormonat
  if (akt.vollstaendig && erste > ab) {
    const vor = await leseMonat(...vorher(j, m));
    if (vor) { await reicheBis(vor, ab); const w = wandle(vor.zeilen, vor.sp, ab); aus = aus.concat(w.aus); erste = Math.min(erste, w.erste); }
  }
  aus.reverse(); // älteste zuerst
  // ehrlich: reicht das Gelesene nicht bis 24 h zurück, beginnt der Zeitraum bei der ältesten gelesenen Schnuppe
  const datenAb = aus.length ? Math.max(ab, aus[0][0] * 1000) : ab;
  return {
    quelle: 'Global Meteor Network (globalmeteornetwork.org), CC BY 4.0',
    datenBis: new Date(neueste).toISOString(), datenAb: new Date(datenAb).toISOString(),
    abgerufen: new Date().toISOString(), felder: FELDER, z: aus,
  };
}
