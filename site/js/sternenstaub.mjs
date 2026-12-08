// Sternenstaub — die Sternschnuppen der letzten 24 Stunden auf der Erdkugel, Tipp = Bahn zurück durchs Sonnensystem.
// Daten: Global Meteor Network (CC BY 4.0) über /api/schnuppen, Notfall: data/schnuppen.json.
// Erdtexturen: Solar System Scope (CC BY 4.0). Kometenbahnen: JPL Small-Body Database. three.js r170 (MIT).
import * as THREE from './three.module.js';
import * as B from './bahn.mjs';

const $ = id => document.getElementById(id);
const canvas = $('welt');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const PX = Math.min(devicePixelRatio || 1, 2);
renderer.setPixelRatio(PX);
renderer.setClearColor(0x04060c, 1);
const gross = Math.max(screen.width, screen.height) * (devicePixelRatio || 1) > 1700;
const leise = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Namen ----------
const DEUTSCH = { GEM: 'Geminiden', HYD: 'Sigma-Hydriden', MON: 'Dezember-Monocerotiden', NOO: 'November-Orioniden',
  DKD: 'Dezember-Kappa-Draconiden', DAD: 'Dezember-Alpha-Draconiden', EHY: 'Eta-Hydriden', PSU: 'Psi-Ursae-Majoriden',
  ORS: 'Südliche Chi-Orioniden', THA: 'November-Theta-Aurigiden', QUA: 'Quadrantiden', URS: 'Ursiden', PER: 'Perseiden',
  LEO: 'Leoniden', ORI: 'Orioniden', ETA: 'Eta-Aquariiden', LYR: 'Lyriden', DRA: 'Draconiden', STA: 'Südliche Tauriden',
  NTA: 'Nördliche Tauriden', COM: 'Comae Bereniciden', SDA: 'Südliche Delta-Aquariiden', CAP: 'Alpha-Capricorniden', KCG: 'Kappa-Cygniden' };
let IAU = {}, KOMET = {};
// Englische IAU-Namen eindeutschen: „December kappa-Draconids“ → „Dezember-Kappa-Draconiden“, „Southern Taurids“ → „Südliche Tauriden“
const MONAT = { January: 'Januar', February: 'Februar', March: 'März', May: 'Mai', June: 'Juni', July: 'Juli', October: 'Oktober', December: 'Dezember' };
function deutschIAU(n) {
  let vor = '';
  const w = n.split(' ').filter(x => {
    if (x === 'Northern') { vor = 'Nördliche '; return false; }
    if (x === 'Southern') { vor = 'Südliche '; return false; }
    return true;
  }).map(x => x === 'Daytime' ? 'Tages' : MONAT[x] || x);
  const teile = w.join('-').split('-').map(x => x.replace(/ids$/, 'iden')).map(x => x[0].toUpperCase() + x.slice(1));
  return vor + teile.join('-');
}
const stromName = c => !c ? 'Einzelgänger' : DEUTSCH[c] || (IAU[c] && deutschIAU(IAU[c].name)) || `Kleiner Strom (${c})`;
const genitiv = n => n.replace(/^(Nördlich|Südlich)e /, '$1en ');           // „der Südlichen Tauriden“
const GEN_PLANET = { Merkur: 'des Merkur', Venus: 'der Venus', Erde: 'der Erde', Mars: 'des Mars', Jupiter: 'des Jupiter', Saturn: 'des Saturn', Uranus: 'des Uranus', Neptun: 'des Neptun' };
let regionName = c => c;
// Ländernamen im Dativ („in den USA“), Stationskürzel beginnen mit dem Länderkürzel (GMN schreibt UK statt GB)
const DATIV = { US: 'den USA', GB: 'Großbritannien', UK: 'Großbritannien', NL: 'den Niederlanden', CH: 'der Schweiz', SK: 'der Slowakei', TR: 'der Türkei', CZ: 'Tschechien', AE: 'den Emiraten', PH: 'den Philippinen' };
try { const dn = new Intl.DisplayNames(['de'], { type: 'region' }); regionName = c => { if (DATIV[c]) return DATIV[c]; try { return dn.of(c) || c; } catch (_) { return c; } }; } catch (_) { regionName = c => DATIV[c] || c; }
const zahlDe = (x, st = 0) => x.toLocaleString('de-DE', { minimumFractionDigits: st, maximumFractionDigits: st });
const zeitDe = (ms, mitTag = true) => new Date(ms).toLocaleString('de-DE', mitTag
  ? { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }
  : { hour: '2-digit', minute: '2-digit' });

// ---------- Kamera, Szenen ----------
const erdSzene = new THREE.Scene(), sonnSzene = new THREE.Scene();
const kamE = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
const kamS = new THREE.PerspectiveCamera(42, 1, 0.001, 5000);
let ansicht = 'erde';

const lader = new THREE.TextureLoader();
const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const tex = (n, wdh) => { const t = lader.load(`textures/${n}.webp`); t.anisotropy = ANISO; if (wdh) t.wrapS = THREE.RepeatWrapping; return t; };
const K = gross ? '4k' : '2k';

// weiches Leuchten als Textur (für Sonne, Planeten, Komet)
function leuchtTextur(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const v = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, f] of stops) v.addColorStop(o, f);
  g.fillStyle = v; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

// ---------- Erde ----------
const sonne = new THREE.Vector3(1, 0, 0);
// Scharfer Flicken (NASA Blue Marble + Black Marble, ≈1 km je Bildpunkt) um den Ort, den man gerade ansieht:
// 3×3 Zellen à 9°, zusammengesetzt auf einer Leinwand. Fehlende Zellen bleiben durchsichtig → dort die 4k-Kugel.
const leerTex = new THREE.DataTexture(new Uint8Array(4), 1, 1); leerTex.needsUpdate = true;
const detail = { t: { value: leerTex }, n: { value: leerTex }, b: { value: new THREE.Vector3(0, 0, 1) }, mix: { value: 0 }, lod: { value: 3.32 } };
const erdeMat = new THREE.ShaderMaterial({
  uniforms: { tag: { value: tex('tag_' + K) }, nacht: { value: tex('nacht_' + K) }, wolken: { value: tex('wolken_2k', true) },
    sonne: { value: sonne }, kam: { value: new THREE.Vector3() }, zeit: { value: 0 },
    detT: detail.t, detN: detail.n, detB: detail.b, detMix: detail.mix, detLod: detail.lod },
  vertexShader: `varying vec3 vN; varying vec2 vUv;
    void main(){ vN = normalize(position); vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tag; uniform sampler2D nacht; uniform sampler2D wolken; uniform vec3 sonne; uniform vec3 kam; uniform float zeit;
    uniform sampler2D detT; uniform sampler2D detN; uniform vec3 detB; uniform float detMix; uniform float detLod;
    varying vec3 vN; varying vec2 vUv;
    void main(){
      vec3 n = normalize(vN);
      float s = dot(n, sonne);
      vec3 tagT = texture2D(tag, vUv).rgb, nachtT = texture2D(nacht, vUv).rgb;
      float dm = 0.0;
      if (detMix > 0.0) {
        // detB = (Westrand in Grad, Nordrand in Grad, Kantenlänge in Grad)
        float lon = vUv.x * 360.0 - 180.0, lat = vUv.y * 180.0 - 90.0;
        vec2 p = vec2(mod(lon - detB.x + 720.0, 360.0), detB.y - lat) / detB.z;
        if (p.x < 1.0 && p.y > 0.0 && p.y < 1.0) {
          vec2 q = vec2(p.x, 1.0 - p.y);
          // Nur die FEINE Zeichnung des Flickens wird übernommen, Farbe und Helligkeit bleiben die der Grundkarte:
          // Flicken geteilt durch sich selbst, auf Grundkarten-Schärfe weichgezeichnet (Mip-Stufe detLod = log2(Flicken-
          // schärfe / Kartenschärfe), siehe ladeDetail). Eine feste Angleichung (×1,75) passte nur über Land;
          // über dem Meer ist Blue Marble ~3× dunkler als die Grundkarte → dunkles Quadrat (Prüffund 08.12., Neuseeland).
          vec4 dt = texture2D(detT, q), dL = textureLod(detT, q, detLod);
          vec3 dtL = dL.rgb / max(dL.a, 0.01);                 // fehlende Zellen sind durchsichtig-schwarz → herausrechnen
          dm = smoothstep(0.75, 1.0, dL.a) * dt.a * detMix * smoothstep(0.0, 0.14, p.x) * smoothstep(1.0, 0.86, p.x) * smoothstep(0.0, 0.14, p.y) * smoothstep(1.0, 0.86, p.y);
          vec4 nH = texture2D(detN, q), nL = textureLod(detN, q, detLod);
          tagT = mix(tagT, tagT * clamp((dt.rgb + 0.03) / (dtL + 0.03), 0.4, 2.5), dm);
          nachtT = mix(nachtT, max(nachtT + (nH.rgb - nL.rgb / max(nL.a, 0.01)) * 1.3, 0.0), dm); // Lichter: Feinheit dazu
        }
      }
      vec3 tagF = tagT * (0.30 + 0.62 * smoothstep(-0.04, 0.5, s));
      vec3 nachtF = nachtT * vec3(1.0, 0.80, 0.52) * 1.35 + vec3(0.012, 0.018, 0.05);
      float tag = smoothstep(-0.10, 0.08, s);
      vec3 f = mix(nachtF, tagF, tag);
      vec2 wUv = vUv + vec2(fract(zeit / 3000.0), 0.0);
      float wc = smoothstep(0.2, 0.9, texture2D(wolken, wUv).r) * (1.0 - 0.5 * dm); // grobe Wolken über scharfem Land dünner
      vec3 wTag = mix(vec3(1.0, 0.72, 0.55), vec3(0.96, 0.97, 1.0), smoothstep(0.02, 0.32, s)) * (0.25 + 0.7 * smoothstep(-0.06, 0.4, s));
      f = mix(f, mix(f * 0.5 + vec3(0.010, 0.014, 0.035), wTag, smoothstep(-0.12, 0.06, s)), wc * 0.78);
      float kern = exp(-pow((s + 0.004) / 0.016, 2.0)), hof = exp(-pow((s + 0.03) / 0.08, 2.0));
      f += hof * vec3(0.85, 0.5, 0.5) * 0.07;
      float rand = pow(1.0 - max(dot(n, normalize(kam - n)), 0.0), 2.6);
      f += rand * mix(vec3(0.08, 0.11, 0.32), vec3(0.42, 0.6, 1.0), tag) * 0.85;
      gl_FragColor = vec4(f, 1.0);
    }`
});
erdSzene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), erdeMat));
const luftMat = new THREE.ShaderMaterial({
  uniforms: { sonne: { value: sonne } },
  vertexShader: `varying vec3 vN; varying vec3 vW;
    void main(){ vN = normalize(normalMatrix * normal); vW = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 sonne; varying vec3 vN; varying vec3 vW;
    void main(){
      float i = pow(max(0.0, 0.72 - dot(vN, vec3(0.0, 0.0, 1.0))), 3.2);
      float s = dot(vW, sonne);
      vec3 c = mix(vec3(0.14, 0.18, 0.52), vec3(0.42, 0.66, 1.0), smoothstep(-0.2, 0.4, s));
      c = mix(c, vec3(1.0, 0.72, 0.45), exp(-pow(s / 0.18, 2.0)) * 0.7);
      gl_FragColor = vec4(c * i * 2.2, i);
    }`,
  side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false
});
erdSzene.add(new THREE.Mesh(new THREE.SphereGeometry(1.085, 96, 64), luftMat));

// ---------- Scharfe Erde: Flicken nachladen ----------
// Nur dort, wo Kameras des Netzes stehen, liegen Zellen bereit (werkzeug/zellen.py + erdkacheln.py).
// je Zelle; am Handy halbe Auflösung (3×3 Zellen à 1024² wären ~100 MB Grafikspeicher). `gross` allein reicht dafür nicht:
// fast jedes Handy hat über 1.700 Gerätepixel (390×844 bei 3-fach = 2.532) — Prüffund 08.12.
const handy = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600;
const DET_PX = gross && !handy ? 1024 : 512;
let detZellen = null, detKern = null, detSchluessel = '', detLaedt = false, detZiel = 0, detWunsch = null;
fetch('textures/detail/index.json').then(r => r.ok ? r.json() : null)
  .then(j => {
    if (!j) return;
    detZellen = new Set(j.zellen.map(([c, r]) => c + '_' + r));
    // Mitte eines Flickens nur, wo alle 8 Nachbarn da sind — sonst hätte er eine harte Kante mitten im Bild
    detKern = new Set(j.zellen.filter(([c, r]) => [-1, 0, 1].every(i => [-1, 0, 1].every(k => r + k < 0 || r + k > 19 || detZellen.has(((c + i + 40) % 40) + '_' + (r + k))))).map(([c, r]) => c + '_' + r));
    if (detWunsch) ladeDetail(...detWunsch); // Tipp kam, bevor die Liste da war
  }).catch(() => {});
const ladeBild = src => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
const latLon = v => { const l = v.length(); return [Math.asin(v.y / l) / Math.PI * 180, Math.atan2(-v.z, v.x) / Math.PI * 180]; };
async function ladeDetail(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  // Läuft schon ein Auftrag, den Wunsch merken und danach nachholen — vorher ging er verloren: Tipp in den USA,
  // während Europa noch lud → Sturz und Reise ohne scharfen Flicken (Prüffund 08.12., nachgestellt mit langsamem Netz)
  detWunsch = [lat, lon];
  if (!detZellen || detLaedt) return;
  detWunsch = null;
  const c = ((Math.floor((lon + 180) / 9) % 40) + 40) % 40, r = Math.min(19, Math.max(0, Math.floor((90 - lat) / 9)));
  const r0 = Math.min(17, Math.max(0, r - 1)); // drei Zeilen, nie über einen Pol hinaus
  const schl = c + '_' + r0;
  if (schl === detSchluessel || !detKern.has(c + '_' + r)) return; // schon da, oder hier gibt es keine: alter Flicken bleibt
  detLaedt = true;
  try {
    const N = DET_PX * 3, leinwand = () => { const l = document.createElement('canvas'); l.width = l.height = N; return l; };
    const lt = leinwand(), ln = leinwand(), gt = lt.getContext('2d'), gn = ln.getContext('2d');
    const auftraege = []; let fehlt = 0;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const id = ((c - 1 + i + 40) % 40) + '_' + (r0 + j);
      if (!detZellen.has(id)) continue;
      auftraege.push(Promise.all([ladeBild(`textures/detail/t_${id}.webp`), ladeBild(`textures/detail/n_${id}.webp`)]).then(([a, b]) => {
        if (a && b) { gt.drawImage(a, i * DET_PX, j * DET_PX, DET_PX, DET_PX); gn.drawImage(b, i * DET_PX, j * DET_PX, DET_PX, DET_PX); }
        else fehlt++;
      }));
    }
    await Promise.all(auftraege);
    const neu = l => { const t = new THREE.CanvasTexture(l); t.anisotropy = ANISO; return t; };
    const alt = [detail.t.value, detail.n.value];
    detail.mix.value = 0; detZiel = 1;
    detail.t.value = neu(lt); detail.n.value = neu(ln);
    detail.b.value.set(((c - 1 + 40) % 40) * 9 - 180, 90 - r0 * 9, 27);
    detail.lod.value = Math.log2(N / ((K === '4k' ? 4096 : 2048) * 27 / 360)); // Flicken so weich wie die Grundkarte
    for (const t of alt) if (t !== leerTex) t.dispose();
    detSchluessel = fehlt ? '' : schl; // fehlte eine Zelle (Netz), beim nächsten Anlass neu versuchen statt für immer Loch
  } finally {
    detLaedt = false;
    if (detWunsch) { const [a, b] = detWunsch; detWunsch = null; ladeDetail(a, b); }
  }
}

// Sterne (fester Zufall) — für beide Szenen
function sterne(radius, n, saat) {
  let z = saat; const r = () => (z = z * 16807 % 2147483647) / 2147483647;
  const pos = new Float32Array(n * 3), gr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1, w = r() * Math.PI * 2, k = Math.sqrt(1 - u * u);
    pos.set([radius * k * Math.cos(w), radius * u, radius * k * Math.sin(w)], i * 3); gr[i] = r() ** 1.6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('gr', new THREE.BufferAttribute(gr, 1));
  return new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { zeit: { value: 0 }, px: { value: PX } },
    vertexShader: `attribute float gr; uniform float zeit; uniform float px; varying float a;
      void main(){ a = (0.22 + gr * 0.78) * (0.7 + 0.3 * sin(zeit * (0.6 + gr * 2.2) + gr * 97.0));
        gl_PointSize = (0.7 + gr * 2.4) * px; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying float a; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.92, 0.94, 1.0), a * smoothstep(0.5, 0.0, d)); }`,
    transparent: true, depthWrite: false
  }));
}
const sterneE = sterne(80, 1800, 7); erdSzene.add(sterneE);
const sterneS = sterne(3000, 2600, 11); sonnSzene.add(sterneS);

// ---------- Daten laden ----------
const LOOP = 120;                  // 24 h laufen in 120 s
const DUR = 1.3;                   // eine Schnuppe glüht 1,3 s auf
const GLUT = 15 / DUR;             // Nachglühen ~15 s (≈ 3 Stunden)
const UEBER = 4.5;                 // Höhe überhöht
let daten = null, M = [], t0 = 0, t1 = 1, codes = [], stromZahl = new Map();

async function json(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }
async function ladeDaten() {
  let d = null;
  try {
    const r = await fetch('api/schnuppen');
    if (r.ok) { d = await r.json(); if (!d.z || !d.z.length) d = null; else if (r.headers.get('X-Ersatzstand')) d.ersatz = true; }
  } catch (_) { d = null; }
  if (!d) { d = await json('data/schnuppen.json'); d.ersatz = true; } // mitgelieferte Notfall-Kopie
  return d;
}

// Tempo beim Eintritt in die Lufthülle: GMN gibt vg = geozentrisch OHNE Erdanziehung. Die Anziehung beschleunigt
// jedes Korn zusätzlich (Energiesatz): v² = vg² + v_flucht², v_flucht in ~100 km Höhe = 11,1 km/s.
// Damit liegt jede Schnuppe zwischen 11,1 und ~73 km/s — wie es die Physik verlangt.
const eintritt = vg => Number.isFinite(vg) ? Math.sqrt(vg * vg + 11.1 * 11.1) : NaN;
// Farbe nach Eintrittstempo: langsame Schnuppen leuchten eher gelb-orange (Natrium, Eisen), schnelle eher
// weiß bis blaugrün (Magnesium, angeregter Luftsauerstoff) — grobe Tendenz aus Meteorspektren, keine Messung je Schnuppe
const tempoFarbe = vg => {
  // Kräftig gesättigt und OHNE Weiß in der Mitte: übereinanderliegende Striche addieren sich, Weiß ließe die Farbe
  // schon bei zwei Strichen ausbrennen (designkritik 08.12.: „weiße Klumpen, Tempo-Farbe unsichtbar“)
  const st = [[12, [1.0, 0.36, 0.08]], [26, [1.0, 0.64, 0.16]], [40, [0.96, 0.90, 0.34]], [56, [0.42, 1.0, 0.58]], [72, [0.36, 0.68, 1.0]]];
  if (!(vg > st[0][0])) return st[0][1];
  for (let k = 1; k < st.length; k++) if (vg <= st[k][0]) {
    const [a, fa] = st[k - 1], [b, fb] = st[k], u = (vg - a) / (b - a); return fa.map((x, j) => x + (fb[j] - x) * u);
  }
  return st[st.length - 1][1];
};

const MAXMISCH = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
function baueSchnuppen() {
  const F = daten.felder, ix = n => F.indexOf(n);
  const I = Object.fromEntries(F.map((n, k) => [n, k]));
  t0 = Date.parse(daten.datenAb); t1 = Date.parse(daten.datenBis);
  const spanne = (t1 - t0) / 1000;
  for (const z of daten.z) {
    const g = n => z[I[n]];
    if (![g('latB'), g('lonB'), g('latE'), g('lonE'), g('hB'), g('hE')].every(Number.isFinite)) continue;
    const mag = Number.isFinite(g('mag')) ? g('mag') : 1.5;
    const hell = Math.min(1.2, Math.max(0.12, (3.5 - mag) / 8));
    const rE = 1 + g('hE') / 6371 * UEBER, rB = 1 + g('hB') / 6371 * UEBER;
    const E = new THREE.Vector3(...B.vektor(g('latE'), g('lonE'), 1));
    const A0 = new THREE.Vector3(...B.vektor(g('latB'), g('lonB'), 1));
    // Spur auf der Kugel verlängern (echte Spuren sind 20–60 km, auf der ganzen Erde unsichtbar), Richtung bleibt echt
    let h = A0.clone().sub(E); h.addScaledVector(E, -h.dot(E));
    const echt = h.length();
    if (echt < 1e-7) h.set(0, 1, 0).addScaledVector(E, -E.y).normalize(); else h.divideScalar(echt);
    const lang = Math.min(0.15, Math.max(0.045, echt * 16)) * (0.8 + 0.5 * hell);
    const A = E.clone().addScaledVector(h, lang).normalize().multiplyScalar(rE + (rB - rE) * 1.6);
    const code = g('code') || '';
    if (!codes.includes(code)) codes.push(code);
    stromZahl.set(code, (stromZahl.get(code) || 0) + 1);
    M.push({ t: g('t') * 1000, aT: (g('t') * 1000 - t0) / 1000 / spanne * LOOP, code, ci: codes.indexOf(code),
      A, E: E.multiplyScalar(rE), hell, farbe: tempoFarbe(eintritt(g('vg'))), roh: z, I });
  }
  M.sort((a, b) => a.aT - b.aT);
}

// ---------- Schnuppen als Shader-Striche + Köpfe/Nachglühen ----------
const uni = { uT: { value: 0 }, uDur: { value: DUR }, uSel: { value: -1 }, uPx: { value: PX }, uAufl: { value: new THREE.Vector2(1, 1) }, uGlut: { value: GLUT }, uWahl: { value: -1 }, uZoom: { value: 1 }, uHover: { value: -1 } };
function baueGeometrie() {
  const n = M.length;
  const sA = new Float32Array(n * 12), sB = new Float32Array(n * 12), sEcke = new Float32Array(n * 8), sT = new Float32Array(n * 4),
    sH = new Float32Array(n * 4), sF = new Float32Array(n * 12), sC = new Float32Array(n * 4), sI = new Float32Array(n * 4);
  const idx = new Uint32Array(n * 6);
  const pA = new Float32Array(n * 3), pB = new Float32Array(n * 3), pT = new Float32Array(n), pH = new Float32Array(n), pF = new Float32Array(n * 3), pC = new Float32Array(n), pI = new Float32Array(n);
  const ecken = [[-1, 0], [1, 0], [-1, 1], [1, 1]];
  M.forEach((m, k) => {
    for (let j = 0; j < 4; j++) {
      const v = k * 4 + j;
      sA.set([m.A.x, m.A.y, m.A.z], v * 3); sB.set([m.E.x, m.E.y, m.E.z], v * 3); sEcke.set(ecken[j], v * 2);
      sT[v] = m.aT; sH[v] = m.hell; sF.set(m.farbe, v * 3); sC[v] = m.ci; sI[v] = k;
    }
    idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3], k * 6);
    pA.set([m.A.x, m.A.y, m.A.z], k * 3); pB.set([m.E.x, m.E.y, m.E.z], k * 3); pT[k] = m.aT; pH[k] = m.hell; pF.set(m.farbe, k * 3); pC[k] = m.ci; pI[k] = k;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(sB.slice(), 3)); // nur für Begrenzung; echte Lage im Shader
  for (const [n2, a, s] of [['aA', sA, 3], ['aB', sB, 3], ['aEcke', sEcke, 2], ['aT', sT, 1], ['aHell', sH, 1], ['aFarbe', sF, 3], ['aCode', sC, 1], ['aI', sI, 1]])
    g.setAttribute(n2, new THREE.BufferAttribute(a, s));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const kopfzeilen = `uniform float uT, uDur, uSel, uPx, uGlut, uWahl, uZoom, uHover; uniform vec2 uAufl;
    attribute vec3 aA, aB; attribute float aT, aHell, aCode, aI; attribute vec3 aFarbe;
    float auswahl(){ if (uHover >= 0.0 && abs(aI - uHover) < 0.5) return 2.2; // Maus darüber: diese wird es
      if (uWahl >= 0.0) return abs(aI - uWahl) < 0.5 ? 1.6 : 0.10; return (uSel < 0.0 || abs(aCode - uSel) < 0.5) ? 1.0 : 0.10; }`;
  const strich = new THREE.Mesh(g, new THREE.ShaderMaterial({
    // DoubleSide: die Vierecke werden im Shader quer zur Bildschirmrichtung aufgespannt, ihre Drehrichtung ist fest
    // "falsch herum" — mit FrontSide verwarf die Grafikkarte ALLE Striche (gemessen 08.12.)
    // MAX statt Addieren: übereinanderliegende Striche behalten ihre Farbe (Addieren machte dichte Gruppen weiß, 08.12.)
    uniforms: uni, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...MAXMISCH,
    vertexShader: kopfzeilen + `attribute vec2 aEcke; varying vec2 vE; varying vec3 vF; varying float vH, vK, vAkt, vGl, vS, vLen, vB;
      // Ein Strich: der Kopf fliegt von A nach B (p 0..1), dahinter ein heißer Schweif; danach bleibt eine feine,
      // verblassende Spur (Nachglühen ~3 h Datenzeit). Breite in Bildschirm-Pixeln, unabhängig vom Zoom.
      void main(){
        float p = (uT - aT) / uDur;
        if (p < 0.0 || p > 1.0 + uGlut) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float kopf = clamp(p, 0.0, 1.0);
        vec3 P = mix(aA, aB, aEcke.y * kopf);
        vec4 c = projectionMatrix * modelViewMatrix * vec4(P, 1.0);
        vec4 ca = projectionMatrix * modelViewMatrix * vec4(aA, 1.0), cb = projectionMatrix * modelViewMatrix * vec4(aB, 1.0);
        vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * uAufl; float L = length(d); d = L > 0.0001 ? d / L : vec2(1.0, 0.0);
        vec2 nn = vec2(-d.y, d.x);
        float b = (2.6 + 4.6 * aHell) * uPx * (0.75 + 0.25 * uZoom);
        c.xy += (nn * aEcke.x * b + d * (aEcke.y * 2.0 - 1.0) * b * 0.6) / uAufl * 2.0 * c.w;
        gl_Position = c;
        vE = aEcke; vF = aFarbe; vH = aHell; vK = max(kopf, 0.001);
        vB = b; vLen = L * kopf * 0.5 + 1.2 * b; // Strichlänge in Pixeln (L ist doppelt, da NDC-Spanne 2)
        vAkt = smoothstep(0.0, 0.05, p) * (1.0 - smoothstep(1.0, 1.7, p));
        float g = clamp((p - 1.0) / uGlut, 0.0, 1.0);
        vGl = smoothstep(0.3, 1.0, p) * (1.0 - g) * (1.0 - g);
        vS = auswahl();
      }`,
    fragmentShader: `varying vec2 vE; varying vec3 vF; varying float vH, vK, vAkt, vGl, vS, vLen, vB;
      void main(){
        float hinter = (1.0 - vE.y) * vK;                  // Abstand hinter dem Kopf, in Spurlängen
        float heiss = exp(-hinter / 0.2);
        // Tropfenform statt stumpfem Klotz: runde Kappe vorn, Schweif wird nach hinten schmaler
        float pxV = (1.0 - vE.y) * vLen, vorn = max(0.6 * vB - pxV, 0.0) / vB;
        float q = sqrt(vE.x * vE.x / (mix(0.4, 1.0, heiss) * mix(0.4, 1.0, heiss)) + vorn * vorn * 9.0);
        float glow = exp(-q * q * 6.0), kern = exp(-q * q * 46.0), fein = exp(-q * q * 28.0);
        vec3 aktiv = (vF * glow * 1.0 + mix(vF, vec3(1.0), 0.35) * kern * heiss * 0.6) * heiss * vAkt * (0.55 + 0.7 * vH);
        vec3 spur = vF * fein * smoothstep(0.0, 0.5, vE.y) * vGl * (0.16 + 0.16 * vH);
        vec3 f = (aktiv + spur) * vS;
        float m = max(f.r, max(f.g, f.b)); f *= m > 0.95 ? 0.95 / m : 1.0; // farbtreu kappen: nie über den hellsten Kanal hinaus zu Weiß
        gl_FragColor = vec4(f, 1.0);
      }`
  }));
  strich.frustumCulled = false; erdSzene.add(strich);

  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pB.slice(), 3));
  for (const [n2, a, s] of [['aA', pA, 3], ['aB', pB, 3], ['aT', pT, 1], ['aHell', pH, 1], ['aFarbe', pF, 3], ['aCode', pC, 1], ['aI', pI, 1]])
    pg.setAttribute(n2, new THREE.BufferAttribute(a, s));
  // Köpfe = weicher Lichthof: ADDIERT (das Glühen darf sich in dichten Gruppen sammeln), aber schwach und farbig —
  // die Striche darunter mischen per MAX und behalten so ihre Tempo-Farbe
  const koepfe = new THREE.Points(pg, new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: kopfzeilen + `varying float vA; varying vec3 vF; varying float vK;
      void main(){
        float p = (uT - aT) / uDur;
        if (p < 0.0 || p > (uWahl >= 0.0 ? 1.0 + uGlut : 1.25)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(aA, aB, clamp(p, 0.0, 1.0)), 1.0);
        float s = auswahl(); vF = aFarbe;
        if (p <= 1.25) {
          float blitz = smoothstep(0.0, 0.12, p) * (1.0 - smoothstep(0.8, 1.25, p));
          float feuer = aHell > 0.85 ? exp(-pow((p - 0.82) / 0.12, 2.0)) * 1.8 : 0.0; // Feuerkugel: Aufblitzen kurz vor dem Ende
          gl_PointSize = (4.0 + 9.0 * aHell) * (1.0 + feuer) * uPx * (0.7 + 0.3 * uZoom);
          vA = (0.5 * blitz + feuer) * s; vK = 1.0;
        } else {
          float g = (p - 1.25) / (uGlut - 0.25);
          gl_PointSize = (2.4 + 2.2 * aHell) * uPx * (uWahl >= 0.0 && s > 1.0 ? 3.0 : 1.0);
          vA = 0.42 * (1.0 - g) * (1.0 - g) * min(s, 1.0) + (s > 1.0 ? 0.7 : 0.0); vK = 0.0;
        }
      }`,
    fragmentShader: `varying float vA; varying vec3 vF; varying float vK;
      void main(){
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float glow = exp(-d * d * (vK > 0.5 ? 4.0 : 2.6)), kern = exp(-d * d * 30.0) * vK;
        gl_FragColor = vec4(mix(vF, vec3(1.0), kern * 0.3) * (glow + 0.6 * kern) * vA * glow * 0.45, 1.0);
      }`
  }));
  koepfe.frustumCulled = false; erdSzene.add(koepfe);
}

// ---------- Erd-Kamera + Gesten ----------
let blick = new THREE.Vector3(...B.vektor(38, 8)).normalize(), freiBis = 0;
let zoom = 1, zoomZiel = 1, ABSTAND = 4, versatzY = 0, schmal = false;
const ZMAX = 7; // so nah, dass auch dichte Gruppen (viele Kameras über Kroatien) auseinanderliegen
function groesse() {
  const w = innerWidth, h = innerHeight; schmal = w <= 760;
  renderer.setSize(w, h, false);
  const db = renderer.getDrawingBufferSize(new THREE.Vector2()); uni.uAufl.value.copy(db);
  for (const k of [kamE, kamS]) k.aspect = w / h;
  if (schmal) {
    const oben = $('kopf').getBoundingClientRect().bottom + 6, unten = h - 205;
    const r = Math.min(w * 0.46, (unten - oben) * 0.46);
    ABSTAND = Math.sqrt(1 + (h / (2 * r * Math.tan(15 * Math.PI / 180))) ** 2);
    versatzY = h / 2 - (oben + unten) / 2;
    eOff = { x: 0, y: versatzY };
  } else {
    ABSTAND = 4.25;
    eOff = { x: -w * 0.15, y: h * 0.02 };
  }
  kamE.setViewOffset(w, h, eOff.x, eOff.y, w, h);
  kamE.updateProjectionMatrix();
  sOff = { x: schmal ? 0 : -w * 0.14, y: schmal ? h * 0.2 : 0 };
  kamS.clearViewOffset(); kamS.setViewOffset(w, h, sOff.x, sOff.y, w, h); kamS.updateProjectionMatrix();
}
addEventListener('resize', groesse);

const finger = new Map(); let spreiz0 = 0, zoom0 = 1, druck = null;
const spreizung = () => { const [a, b] = [...finger.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.addEventListener('wheel', e => { e.preventDefault();
  if (ansicht === 'erde') zoomZiel = Math.min(ZMAX, Math.max(1, zoomZiel * Math.exp(-e.deltaY * 0.0015)));
  else sAbstandZiel = Math.min(400, Math.max(0.05, sAbstandZiel * Math.exp(e.deltaY * 0.0015)));
  freiBis = performance.now() + 15000; sFrei = true; }, { passive: false });
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); finger.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (finger.size === 2) { spreiz0 = spreizung(); zoom0 = ansicht === 'erde' ? zoomZiel : sAbstandZiel; druck = null; }
  else druck = { x: e.clientX, y: e.clientY, t: performance.now(), weg: 0 };
  canvas.classList.add('zieht');
});
canvas.addEventListener('pointermove', e => {
  const f = finger.get(e.pointerId); if (!f) { schwebe(e); return; }
  const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
  if (druck) druck.weg += Math.abs(dx) + Math.abs(dy);
  if (finger.size === 2) {
    if (spreiz0 > 0) { const q = spreizung() / spreiz0;
      if (ansicht === 'erde') zoomZiel = Math.min(ZMAX, Math.max(1, zoom0 * q)); else sAbstandZiel = Math.min(400, Math.max(0.05, zoom0 / q)); }
    freiBis = performance.now() + 15000; sFrei = true; return;
  }
  if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
  if (ansicht === 'erde') {
    const s = 0.0042 / zoom * (ABSTAND / 4);
    const rechts = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), blick).normalize();
    blick.addScaledVector(rechts, -dx * s).addScaledVector(new THREE.Vector3(0, 1, 0), dy * s).normalize();
    if (Math.abs(blick.y) > 0.95) { blick.y = Math.sign(blick.y) * 0.95; blick.normalize(); }
    freiBis = performance.now() + 15000;
  } else {
    sAzi -= dx * 0.006; sEle = Math.min(1.45, Math.max(-1.2, sEle + dy * 0.005)); sFrei = true;
  }
});
const loslassen = e => {
  finger.delete(e.pointerId); if (finger.size < 2) spreiz0 = 0;
  if (!finger.size) canvas.classList.remove('zieht');
  const tipp = druck && e.type === 'pointerup' && druck.weg < 10 && performance.now() - druck.t < 600 && !klickVerwerfen;
  klickVerwerfen = false;
  if (tipp && ansicht === 'erde' && !wechselt) {
    // Maus: genau die Schnuppe, die gerade aufleuchtet (was man sieht, bekommt man); Finger: tippe()
    if (e.pointerType === 'mouse' && uni.uHover.value >= 0) oeffneBahn(uni.uHover.value); else tippe(e.clientX, e.clientY);
  } else if (tipp && ansicht === 'sonne' && reiseLaeuft()) ueberspringen();
  else if (tipp && ansicht === 'sonne' && !wechselt && sb && sb.reise && sb.reise.fertig && !$('karte').classList.contains('da')) zeigeKarte();
  druck = null;
};
canvas.addEventListener('pointerup', loslassen); canvas.addEventListener('pointercancel', loslassen);
canvas.addEventListener('pointerleave', () => { if (ansicht === 'erde') setzeHover(-1); });

// Antippen: alle sichtbaren Schnuppen (Kopf oder Nachglühen) im Umkreis des Fingers, nächste zuerst
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
function bildschirm(v, kam) { tmp.copy(v).project(kam); return { x: (tmp.x + 1) / 2 * innerWidth, y: (1 - tmp.y) / 2 * innerHeight, z: tmp.z }; }
const umkreis = () => schmal ? 40 : 30; // Pixel; großzügig, ein Finger ist breiter als ein Strich
function kandidaten(x, y) {
  const uT = uni.uT.value, max = umkreis() ** 2, kp = kamE.position.clone().normalize();
  // sichtbar ist ein Punkt der Kugel, wenn cos(Winkel zur Blickachse) > 1/Kameraabstand (Horizont);
  // Schnuppen liegen etwas über der Oberfläche und sind dadurch knapp hinter dem Rand noch zu sehen — passt
  const horizont = 1 / kamE.position.length();
  const aus = [];
  for (let k = 0; k < M.length; k++) {
    const m = M[k], p = (uT - m.aT) / DUR;
    if (p < 0) break;
    if (p > 1 + GLUT) continue;
    if (uni.uSel.value >= 0 && m.ci !== uni.uSel.value) continue;
    tmp2.copy(m.A).lerp(m.E, Math.min(1, p));
    if (tmp2.clone().normalize().dot(kp) < horizont) continue; // Rückseite
    const s = bildschirm(tmp2, kamE), d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < max) aus.push({ k, d, ort: tmp2.clone() });
  }
  return aus.sort((a, b) => a.d - b.d);
}
let hinZiel = null, angehaltenVonMir = false;
function hinweis(text, ms = 3800) {
  const t = $('tipp'); t.textContent = text; t.classList.remove('weg');
  clearTimeout(hinweis.uhr); hinweis.uhr = setTimeout(() => t.classList.add('weg'), ms);
}
function tippe(x, y) {
  schliesseWahl();
  const c = kandidaten(x, y);
  if (!c.length) { hinweis('Hier glüht gerade keine Sternschnuppe. Tippe auf einen leuchtenden Strich.'); return; }
  // eindeutig: nur eine im Umkreis, oder die zweite liegt mindestens 10 px weiter weg (d ist quadriert).
  // Ein Verhältnis taugt nicht: Finger genau auf einer (0 px), die nächste 1 px daneben, wäre sonst „eindeutig“.
  if (c.length === 1 || Math.sqrt(c[1].d) - Math.sqrt(c[0].d) >= 10) { oeffneBahn(c[0].k); return; }
  if (zoomZiel < ZMAX * 0.9) {
    // mehrere dicht beieinander: anhalten, dorthin drehen und näher heranholen — dann liegen sie auseinander
    if (spielt) { setzeSpiel(false); angehaltenVonMir = true; }
    const mitte = new THREE.Vector3(); for (const k of c.slice(0, 8)) mitte.add(k.ort);
    hinZiel = mitte.normalize(); zoomZiel = Math.min(ZMAX, zoomZiel * 2.6); freiBis = performance.now() + 30000;
    hinweis('Näher herangeholt. Tippe jetzt deine Sternschnuppe an.');
    return;
  }
  zeigeWahl(c.slice(0, 5), x, y); // ganz nah und immer noch dicht: kleine Liste zum Aussuchen
}
function kurzInfo(k) {
  const m = M[k], v = eintritt(m.roh[m.I.vg]);
  return `${stromName(m.code)} · ${zeitDe(m.t, false)} Uhr` + (Number.isFinite(v) ? ` · ${zahlDe(v, 0)} km/s` : '');
}
const cssFarbe = f => `rgb(${f.map(x => Math.round(Math.min(1, x) * 255)).join(',')})`;
function zeigeWahl(liste, x, y) {
  const w = $('wahl');
  const knoepfe = liste.map(({ k }) => {
    const b = document.createElement('button'); b.type = 'button';
    const p = document.createElement('i'); p.style.background = cssFarbe(M[k].farbe);
    b.append(p, kurzInfo(k));
    b.addEventListener('pointerenter', () => setzeHover(k)); b.addEventListener('focus', () => setzeHover(k));
    b.addEventListener('click', () => oeffneBahn(k));
    return b;
  });
  w.replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Welche meinst du?' }), ...knoepfe);
  w.classList.add('da');
  const r = w.getBoundingClientRect();
  w.style.left = Math.min(innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + 'px';
  w.style.top = Math.min(innerHeight - r.height - 8, Math.max(8, y + 18)) + 'px';
  knoepfe[0].focus({ preventScroll: true });
}
function schliesseWahl() { $('wahl').classList.remove('da'); setzeHover(-1); }
let klickVerwerfen = false; // der Klick, mit dem man die Liste schließt, wählt nichts aus (Prüffund 08.12.)
addEventListener('pointerdown', e => { if ($('wahl').classList.contains('da') && !$('wahl').contains(e.target)) { schliesseWahl(); klickVerwerfen = true; } }, true);
// Maus über der Kugel: die Schnuppe unter dem Zeiger leuchtet auf, daneben steht, was sie ist
function setzeHover(k) {
  uni.uHover.value = k; canvas.classList.toggle('zeigt', k >= 0);
  const s = $('schwebe'); if (k < 0) { s.classList.remove('da'); return; }
  s.textContent = kurzInfo(k); s.classList.add('da');
}
function schwebe(e) {
  if (e.pointerType !== 'mouse' || ansicht !== 'erde' || wechselt || $('wahl').classList.contains('da')) return;
  const jetzt = performance.now(); if (jetzt - (schwebe.t || 0) < 40) return; schwebe.t = jetzt;
  const c = kandidaten(e.clientX, e.clientY), k = c.length ? c[0].k : -1;
  if (k !== uni.uHover.value) setzeHover(k);
  if (k >= 0) $('schwebe').style.transform = `translate(${Math.min(innerWidth - 260, e.clientX + 16)}px,${e.clientY + 14}px)`;
}

// ---------- Zeitleiste ----------
let uT = 0, spielt = !leise, zahlAlt = -1;
const BINS = 96;
function baueZeitleiste() {
  const n = new Array(BINS).fill(0);
  for (const m of M) n[Math.min(BINS - 1, Math.floor(m.aT / LOOP * BINS))]++;
  const mx = Math.max(...n, 1);
  $('balken').innerHTML = n.map(v => `<b style="height:${Math.max(2, v / mx * 100).toFixed(1)}%"></b>`).join('');
  // Stundenmarken in Ortszeit (alle 6 Stunden)
  const marken = [];
  const st = new Date(t0); st.setMinutes(0, 0, 0);
  for (let t = st.getTime(); t <= t1; t += 3600000) {
    const d = new Date(t); if (t < t0 || d.getHours() % 6) continue;
    marken.push(`<span style="left:${((t - t0) / (t1 - t0) * 100).toFixed(2)}%">${d.getHours() === 0 ? d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' }) : String(d.getHours()).padStart(2, '0') + ' Uhr'}</span>`);
  }
  $('stunden').innerHTML = marken.join('');
}
const zeitEl = $('zeit');
let scrubbt = false;
function scrub(e) { const r = zeitEl.getBoundingClientRect(); uT = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * LOOP; }
zeitEl.addEventListener('pointerdown', e => { zeitEl.setPointerCapture(e.pointerId); scrubbt = true; scrub(e); });
zeitEl.addEventListener('pointermove', e => { if (scrubbt) scrub(e); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) zeitEl.addEventListener(ev, () => { scrubbt = false; });
zeitEl.addEventListener('keydown', e => { if (e.key === 'ArrowRight') uT = Math.min(LOOP, uT + LOOP / 96); if (e.key === 'ArrowLeft') uT = Math.max(0, uT - LOOP / 96); });
function setzeSpiel(an) {
  spielt = an;
  $('spiel').setAttribute('aria-label', an ? 'Anhalten' : 'Abspielen');
  $('spielBild').innerHTML = an ? '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>' : '<path d="M7 4.5v15l13-7.5z"/>';
}
$('spiel').addEventListener('click', () => { angehaltenVonMir = false; setzeSpiel(!spielt); });

function zeigeZeit() {
  const uZ = Math.min(uT, LOOP); // nach dem Datenende steht die Uhr still (die letzten Schnuppen glühen noch aus)
  const tDaten = t0 + uZ / LOOP * (t1 - t0);
  let lo = 0, hi = M.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (M[mid].aT <= uT) lo = mid + 1; else hi = mid; }
  if (lo !== zahlAlt) { $('zahl').textContent = zahlDe(lo); zahlAlt = lo; }
  const u = zeitDe(tDaten); if ($('uhr').dataset.u !== u) { $('uhr').dataset.u = u; $('uhr').innerHTML = ''; $('uhr').append(u + ' Uhr ', Object.assign(document.createElement('span'), { textContent: '· deine Ortszeit' })); }
  const f = uZ / LOOP;
  $('kopfmarke').style.left = (f * 100).toFixed(2) + '%';
  zeitEl.setAttribute('aria-valuenow', Math.round(f * 100));
  const b = Math.floor(f * BINS);
  if (b !== zeigeZeit.b) { zeigeZeit.b = b; [...$('balken').children].forEach((el, k) => el.classList.toggle('vorbei', k <= b)); }
}

// ---------- Ströme ----------
function baueStroeme() {
  const liste = [...stromZahl.entries()].filter(([c]) => c).sort((a, b) => b[1] - a[1]).slice(0, 6);
  liste.push(['', stromZahl.get('') || 0]);
  const knopf = ([c, n]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.c = codes.indexOf(c); b.setAttribute('aria-pressed', 'false');
    const name = document.createElement('span'); name.textContent = stromName(c);
    if (KOMET[c]) { const mk = document.createElement('span'); mk.className = 'mk'; mk.textContent = KOMET[c].art === 'Komet' ? 'Komet bekannt' : 'Mutterkörper bekannt'; name.append(mk); }
    const z = document.createElement('span'); z.className = 'n'; z.textContent = zahlDe(n);
    b.append(name, z); b.addEventListener('click', () => waehleStrom(+b.dataset.c)); return b; };
  $('stroeme').replaceChildren(...liste.map(x => { const li = document.createElement('li'); li.append(knopf(x)); return li; }));
  $('chips').replaceChildren(...liste.map(([c, n]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.c = codes.indexOf(c);
    b.setAttribute('aria-pressed', 'false'); b.textContent = `${stromName(c)} ${zahlDe(n)}`; b.addEventListener('click', () => waehleStrom(+b.dataset.c)); return b; }));
}
function waehleStrom(ci) {
  uni.uSel.value = uni.uSel.value === ci ? -1 : ci;
  for (const b of document.querySelectorAll('#stroeme button, #chips button')) b.setAttribute('aria-pressed', String(+b.dataset.c === uni.uSel.value));
}

// ---------- Sonnensystem ----------
const sonnGruppe = new THREE.Group(); sonnSzene.add(sonnGruppe);
const sonnTex = leuchtTextur([[0, 'rgba(255,255,255,1)'], [0.06, 'rgba(255,246,220,1)'], [0.16, 'rgba(255,200,120,.55)'], [0.4, 'rgba(255,150,70,.12)'], [1, 'rgba(255,120,40,0)']]);
const punktTex = leuchtTextur([[0, 'rgba(255,255,255,1)'], [0.18, 'rgba(255,255,255,.9)'], [0.45, 'rgba(255,255,255,.18)'], [1, 'rgba(255,255,255,0)']]);
const sonneSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sonnTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
sonnSzene.add(sonneSp);
// ---------- Komet als 3D-Körper: Kern, Koma, gekrümmter Staubschweif, gerader Ionenschweif ----------
// Aktivität und Schweiflänge grob nach Sonnenabstand r (geschätzt, keine Messung): jenseits von ~3 AE ist ein Komet
// ein dunkler, gefrorener Brocken ohne Schweif. Schweife in echter Größenordnung (Zehntel AE), Kern und Koma viel zu groß.
// Asteroiden (Phaethon, 2003 EH1) bekommen keinen Ionenschweif; Phaethon zeigt nahe der Sonne nur einen schwachen Staubschweif.
const komaTex = leuchtTextur([[0, 'rgba(255,255,255,1)'], [0.08, 'rgba(225,255,245,.95)'], [0.25, 'rgba(150,240,215,.38)'], [0.55, 'rgba(90,200,190,.08)'], [1, 'rgba(60,160,170,0)']]);
function kometAktiv(r, art) {
  if (art !== 'Komet') return r < 0.4 ? 0.22 * (1 - r / 0.4) : 0; // Phaethon: nur ganz nahe der Sonne ein Hauch
  const u = Math.min(1, Math.max(0, (3 - r) / 2.5)); return u * u;
}
function baueKomet(k) {
  const g = new THREE.Group(); g.userData.komet = true;
  const zufall = (() => { let z = 4711; return () => (z = z * 16807 % 2147483647) / 2147483647; })();
  const gauss = () => Math.sqrt(-2 * Math.log(zufall() + 1e-9)) * Math.cos(2 * Math.PI * zufall());
  const teilchen = (n, art) => {
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([zufall(), gauss(), gauss(), zufall()], i * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); // Lage entsteht im Shader
    geo.setAttribute('aS', new THREE.BufferAttribute(a, 4));
    const p = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: { uAnti: { value: new THREE.Vector3(1, 0, 0) }, uRueck: { value: new THREE.Vector3(0, 0, 1) }, uK: { value: 1 }, uL: { value: 0 },
        uZeit: { value: 0 }, uPx: { value: PX }, uStark: { value: 0 }, uPxL: { value: 100 } },
      vertexShader: `attribute vec4 aS; uniform vec3 uAnti, uRueck; uniform float uK, uL, uZeit, uPx, uStark, uPxL; varying float vA; varying float vT;
        void main(){
          // aS = (Platz längs, quer 1, quer 2, Tempo); jedes Teilchen wandert vom Kern hinaus und beginnt dann von vorn
          float t = fract(aS.x + uZeit * ${art === 'ion' ? '0.07' : '0.025'} * (0.6 + aS.w));
          vec3 n = normalize(cross(uAnti, uRueck));
          vec3 P;
          ${art === 'ion'
            ? `P = uAnti * uL * t + (uRueck * aS.y + n * aS.z) * uL * 0.010 * (0.25 + 1.6 * t) + uRueck * uL * 0.018 * sin(t * 9.0 + uZeit * 0.8 + aS.w * 6.0) * t;
               vA = pow(1.0 - t, 1.3) * smoothstep(0.0, 0.03, t);`
            : `P = uAnti * uL * t + uRueck * uL * (0.42 * uK * t * t + 0.10 * t * aS.y) + n * uL * 0.035 * t * aS.z;
               vA = pow(1.0 - t, 1.1) * smoothstep(0.0, 0.02, t);`}
          vT = t;
          vA *= uStark;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(P, 1.0);
          // Punktgröße wächst mit der Bildschirmlänge des Schweifs, damit er nah wie fern ein Schleier bleibt
          // große, schwache Punkte: zusammen ein weicher Schleier statt Körner; Helligkeit ∝ 1/Fläche bleibt gleich
          float sz = clamp(uPxL / 26.0, 1.6, 40.0) * (0.55 + 0.9 * (1.0 - t)); // /45 war körnig (Prüffund 08.12., Fotos Encke/Mellish)
          gl_PointSize = sz * uPx;
          vA *= min(1.0, 9.5 / (sz * sz)); // 9,5 statt 7: gleicht den weicheren Punktrand aus (gleiche Gesamthelligkeit)
          if (uStark < 0.003) gl_PointSize = 0.0;
        }`,
      fragmentShader: `varying float vA; varying float vT;
        void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float w = exp(-d * d * 3.0) * (1.0 - smoothstep(0.7, 1.0, d));
          vec3 c = ${art === 'ion' ? 'mix(vec3(0.55, 0.78, 1.0), vec3(0.30, 0.48, 1.0), vT)' : 'mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.80, 0.55), vT)'};
          gl_FragColor = vec4(c * w * vA * ${art === 'ion' ? '1.1' : '0.9'}, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    p.frustumCulled = false; return p;
  };
  const staub = teilchen(gross ? 5000 : 2600, 'staub'), ion = teilchen(gross ? 3000 : 1600, 'ion');
  const koma = new THREE.Sprite(new THREE.SpriteMaterial({ map: komaTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff }));
  const kern = new THREE.Sprite(new THREE.SpriteMaterial({ map: punktTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xfff6e8 }));
  g.add(staub, ion, koma, kern);
  const zustand = { r: 0, stark: 0, Li: 0, Ld: 0 };
  // Stellt den Kometen zur Zeit t an seinen Ort; Schweif von der Sonne weg, Staub bleibt hinter der Bewegung zurück
  g.userData.stelle = t => {
    const o = B.koerperOrt(k, t), o2 = B.koerperOrt(k, t + 86400000);
    if (!o || !o2) return null;
    g.position.set(...o);
    const r = g.position.length(), anti = g.position.clone().normalize();
    const v = new THREE.Vector3(...o2).sub(g.position), rueck = v.clone().negate().addScaledVector(anti, v.dot(anti)).normalize();
    const stark = kometAktiv(r, k.art);
    const Li = k.art === 'Komet' ? 0.28 * Math.min(1.6, 1 / (r * r)) * stark : 0;
    // Asteroid (Phaethon): beobachtet nur ein kurzer, gerader Schweif nahe der Sonne, nach heutiger Deutung Natrium-Gas,
    // nicht Staub. Mit Kometen-Formel wurde er 0,108 AE lang (~45× zu lang, Prüffund 08.12.) → höchstens 0,01 AE
    // (noch ~4× überhöht, damit man ihn sieht; Karte sagt „überhöht“) und ohne Krümmung.
    const Ld = k.art === 'Komet' ? 0.13 * Math.min(2.2, 1 / r ** 1.5) * Math.sqrt(stark) : 0.01 * Math.min(1, stark / 0.15);
    for (const [pt, L, s] of [[staub, Ld, Math.sqrt(stark) * (k.art === 'Komet' ? 1 : 0.6)], [ion, Li, stark]]) {
      const u = pt.material.uniforms; u.uAnti.value.copy(anti); u.uRueck.value.copy(rueck); u.uK.value = k.art === 'Komet' ? 1 : 0; u.uL.value = L; u.uStark.value = L > 0 ? s : 0;
    }
    Object.assign(zustand, { r, stark, Li, Ld, anti, rueck, n: new THREE.Vector3().crossVectors(anti, rueck).normalize() });
    return zustand;
  };
  // je Bild: Größen in Bildschirm-Pixeln halten, Teilchen wandern lassen
  g.userData.bild = (zeit, kam) => {
    const d = Math.max(1e-6, g.position.distanceTo(kam.position)), px = perPx(d);
    const s = zustand.stark;
    koma.scale.setScalar(px * (k.art === 'Komet' ? 18 + 70 * Math.sqrt(s) : 10)); koma.material.opacity = k.art === 'Komet' ? 0.35 + 0.65 * Math.sqrt(s) : 0.25;
    koma.material.color.setRGB(k.art === 'Komet' ? 1 : 0.85, 1, k.art === 'Komet' ? 1 : 0.85);
    kern.scale.setScalar(px * 7);
    for (const [pt, L] of [[staub, zustand.Ld], [ion, zustand.Li]]) {
      const u = pt.material.uniforms; u.uZeit.value = zeit; u.uPxL.value = L / px;
    }
  };
  g.userData.zustand = zustand;
  return g;
}

// ---------- Reise: echte Erde + Mond im Sonnensystem, in wahrer Größe (nur nahe dran zu sehen) ----------
// Gleiche Texturen und Shader wie die große Erdkugel (keine zweite Kopie im Grafikspeicher); eigene Sonne/Kamera.
const D2R = Math.PI / 180;
const erdeS = new THREE.Group();
const erdeKoerper = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({
  uniforms: { tag: erdeMat.uniforms.tag, nacht: erdeMat.uniforms.nacht, wolken: erdeMat.uniforms.wolken, zeit: erdeMat.uniforms.zeit,
    sonne: { value: new THREE.Vector3(1, 0, 0) }, kam: { value: new THREE.Vector3() },
    detT: detail.t, detN: detail.n, detB: detail.b, detMix: detail.mix, detLod: detail.lod },
  vertexShader: erdeMat.vertexShader, fragmentShader: erdeMat.fragmentShader }));
erdeKoerper.add(new THREE.Mesh(new THREE.SphereGeometry(1.085, 96, 64), new THREE.ShaderMaterial({
  uniforms: { sonne: erdeKoerper.material.uniforms.sonne }, vertexShader: luftMat.vertexShader, fragmentShader: luftMat.fragmentShader,
  side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })));
erdeS.add(erdeKoerper); erdeS.scale.setScalar(B.ERDE_R); erdeS.visible = false; sonnSzene.add(erdeS);
const mondS = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
  uniforms: { sonne: { value: new THREE.Vector3(1, 0, 0) } },
  vertexShader: `varying vec3 vN; void main(){ vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 sonne; varying vec3 vN;
    void main(){ vec3 n = normalize(vN); float l = max(dot(n, sonne), 0.0);
      float fleck = 0.5 + 0.5 * sin(n.x * 7.0 + sin(n.y * 5.0) * 2.0) * sin(n.z * 6.0 + n.x * 3.0);
      vec3 c = mix(vec3(0.40, 0.39, 0.38), vec3(0.74, 0.73, 0.71), fleck);
      gl_FragColor = vec4(c * (0.025 + 1.05 * pow(l, 0.8)), 1.0); }` }));
mondS.scale.setScalar(B.MOND_R); mondS.visible = false; sonnSzene.add(mondS);
const mondSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: punktTex, color: 0xd8dbe2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
mondSp.visible = false; sonnSzene.add(mondSp);
// Glut des Staubkorns in der Lufthülle
const glutSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: punktTex, color: 0xffb36a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
glutSp.visible = false; sonnSzene.add(glutSp);

function bahnLinie(b, farbe, deckkraft, nuVon = -180, nuBis = 180, schritte = 512) {
  const pts = [];
  // Geschlossene Bahn ganz: gleichmäßig in der exzentrischen Anomalie E statt in ν. Gleichmäßig in ν liegen bei
  // langgestreckten Bahnen draußen mehrere AE zwischen zwei Punkten (Mellish: ν 170°→180° = 17→54 AE in ~28 Punkten);
  // die Sehnen verfehlen den Kometen dann so weit, dass seine Bahn im nahen Zeitraffer-Bild ganz fehlte (Prüffund 08.12.)
  const ganz = b.e < 1 && nuVon <= -180 && nuBis >= 180;
  for (let k = 0; k <= schritte; k++) {
    let nu = nuVon + (nuBis - nuVon) * k / schritte;
    if (ganz) { const E = Math.PI * (2 * k / schritte - 1); nu = 2 * Math.atan2(Math.sqrt(1 + b.e) * Math.sin(E / 2), Math.sqrt(1 - b.e) * Math.cos(E / 2)) * 180 / Math.PI; }
    const o = B.ortBeiNu(b, nu); if (o.every(Number.isFinite)) pts.push(new THREE.Vector3(...o));
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: farbe, transparent: true, opacity: deckkraft, depthWrite: false, blending: THREE.AdditiveBlending }));
  l.userData.basis = deckkraft; return l;
}
function punkt(farbe, groesse) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: punktTex, color: farbe, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.userData.gr = groesse; return s;
}

let sb = null, sAzi = 0.6, sEle = 0.55, sAbstand = 0.08, sAbstandZiel = 3, sZiel = new THREE.Vector3(), sZielZiel = new THREE.Vector3(), sFrei = false, sStart = 0;
const schilder = $('schilder');
function schild(text, klasse) { const d = document.createElement('div'); d.className = 'schild ' + (klasse || ''); d.textContent = text; schilder.append(d); d._w = d.offsetWidth; d.style.display = 'none'; return d; } // Breite jetzt messen (später evtl. ausgeblendet)

function baueSonnensystem(m) {
  // alte Bahnen freigeben (sonst wächst der Grafikspeicher bei jedem Öffnen); gemeinsame Texturen bleiben
  sonnGruppe.traverse(o => { if (o !== sonnGruppe) { o.geometry?.dispose(); o.material?.dispose(); } });
  sonnGruppe.clear(); schilder.replaceChildren();
  const z = m.roh, I = m.I, g = n => z[I[n]];
  const t = m.t;
  const bahn = { a: g('a'), e: g('e'), i: g('i'), peri: g('peri'), node: g('node'), q: g('q') };
  if (bahn.e < 1 && !(bahn.a > 0) && bahn.q > 0) bahn.a = bahn.q / (1 - bahn.e);
  const erde = B.erdeOrt(t);
  const gueltig = [bahn.e, bahn.i, bahn.peri, bahn.node, bahn.q].every(Number.isFinite);
  const offen = !(bahn.e < 1);
  const objs = { schilder: [] };

  // Planeten
  for (const p of B.PLANETEN) {
    const ist = p.name === 'Erde';
    sonnGruppe.add(bahnLinie(B.planetBahn(p, t), ist ? 0x6fa8ff : 0xb8c4e0, ist ? 0.55 : 0.2, -180, 180, 256));
    const o = new THREE.Vector3(...(ist ? erde : B.planetOrt(p, t)));
    const s = punkt(ist ? 0x7fb4ff : 0xe8ecf6, ist ? 0.022 : 0.014); s.position.copy(o); sonnGruppe.add(s);
    if (ist) objs.erdeSp = s;
    objs.schilder.push({ el: schild(p.name, ist ? 'gross' : ''), pos: s.position, min: p.a });
  }
  objs.schilder.push({ el: schild('Sonne', 'gross'), pos: new THREE.Vector3(0, 0, 0), min: 0, unten: true });

  // Bahn des Staubkorns
  let nuT = 0, linie = null, Q = 1.6;
  if (gueltig) {
    nuT = B.treffNu(bahn, erde);
    if (!offen) {
      linie = bahnLinie(bahn, 0xffc27a, 0.5);
      Q = bahn.a * (1 + bahn.e);
    } else {
      // offene Bahn: nur das Stück bis 8 AE zeichnen
      const nuMax = Math.acos(Math.max(-1, Math.min(1, (bahn.q * (1 + bahn.e) / 8 - 1) / bahn.e))) / Math.PI * 180;
      linie = bahnLinie(bahn, 0xffc27a, 0.45, -nuMax, nuMax);
      Q = 8;
    }
    sonnGruppe.add(linie);
  }
  const staub = punkt(0xffd8a0, 0.03); staub.position.set(...erde); sonnGruppe.add(staub);
  // Spur relativ zum Staubkorn speichern: Ortswerte um 1 AE haben in float32 nur ~9 km Auflösung — nahe der Erde zu grob
  const spurN = 90, spurPos = new Float32Array(spurN * 3), spurFarbe = new Float32Array(spurN * 3), spurAbs = new Float64Array(spurN * 3);
  const spurG = new THREE.BufferGeometry(); spurG.setAttribute('position', new THREE.BufferAttribute(spurPos, 3)); spurG.setAttribute('color', new THREE.BufferAttribute(spurFarbe, 3));
  const spur = new THREE.Line(spurG, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  spur.frustumCulled = false; sonnGruppe.add(spur);
  const staubSchild = schild('Staubkorn', 'staub');
  objs.mondSchild = schild('Mond');

  // Mutterkörper
  const k = KOMET[m.code];
  let kometQ = 0;
  if (k && [k.e, k.i, k.peri, k.node, k.q].every(Number.isFinite)) {
    // geschlossene Bahn ganz zeichnen: ±179,5° ließ am Aphel eine sichtbare Lücke (Mellish: ~0,5 AE, genau neben dem Kometen).
    // 16.384 Punkte (Stücke ≤ 0,02 AE): im Zeitraffer steht die Kamera nur ~0,01 AE vor dem Kometen; längere Stücke ragten
    // hinter die Kamera und wurden ganz verworfen — die Bahn fehlte im Bild (Prüffund 08.12., gemessen in SwiftShader)
    sonnGruppe.add(bahnLinie(k, 0x8ff0d8, 0.42, k.e < 1 ? -180 : -179.5, k.e < 1 ? 180 : 179.5, 16384));
    kometQ = k.a ? k.a * (1 + k.e) : 0;
    const ks = baueKomet(k);
    if (ks.userData.stelle(t)) {
      sonnGruppe.add(ks); objs.komet = ks; objs.kometK = k;
      objs.kometSchild = schild(`${k.name} · Ort an diesem Tag`, 'komet');
      objs.schilder.push({ el: objs.kometSchild, pos: ks.position, min: 0, versatz: 18 });
    }
  }
  const M0 = !offen && gueltig ? B.mAusNu(bahn.e, nuT) : 0;
  const R1 = Math.max(1.8, Math.min(Q * 1.15, 7));
  const R2 = Math.max(R1, Math.min(Math.max(Q, kometQ) * 1.1, 140));
  sb = { m, bahn, offen, gueltig, nuT, M0, staub, spur, spurPos, spurAbs, spurFarbe, spurG, spurN, spurFill: 0, staubSchild, objs, R1, R2, erde: new THREE.Vector3(...erde), Q,
    T: offen ? 7 : 8 + 3 * Math.log10(Math.max(1, bahn.a)), laufAb: performance.now() + 1600, Mstart: null, offenAmEnde: false, erdeGleit: null, offMixAb: 0 };
  sAbstand = 0.06; sAbstandZiel = R1 * 2.1; sZiel.copy(sb.erde); sZielZiel.set(0, 0, 0); sFrei = false; sStart = performance.now();
  sAzi = Math.atan2(-sb.erde.z, sb.erde.x) + 0.9; sEle = 0.62;

  // Reise: das Staubkorn fliegt vom echten Glühort aus rückwärts durch die Zeit, bis zum sonnenfernsten Punkt
  // (offene Bahn: bis 8 AE). Erde, Mond und Korn stehen dabei jeweils am Ort von „vor τ“.
  sb.reise = null;
  if (gueltig && !leise) {
    const f = B.fahrplan(bahn, erde);
    const Z = new THREE.Vector3(...B.geoZuHelio(g('latE'), g('lonE'), g('hE'), t));
    // Die gemessene Bahn verfehlt den Erdmittelpunkt um einige 10.000 km (Messgenauigkeit). Nahe der Erde wird das
    // Korn deshalb an den echten Glühort angeheftet; der Versatz klingt in einem halben Tag ab (dann ist es Millionen km weit).
    const delta = Z.clone().sub(new THREE.Vector3(...f.ort(0)));
    // Abklingen nach geflogener Strecke s (nicht nach Zeit), quadratisch: Abweichung ≈ |δ|·(s/D)², nahe der Erde winzig —
    // so zieht der Versatz flach fliegende Körner nicht in die Erde (Prüffund 08.12., 8 von 1.702)
    const vgKm = Math.max(5, g('vg') || 30), D = 30 * delta.length() * B.AE_KM;
    let ende = 'Woher es kam, weiß niemand.';
    if (k) ende = `Seine Bahn liegt auf der von ${k.name}. Von dort stammt der Staub. Wann er sich löste, weiß niemand.`;
    else if (!f.offen) ende = 'Der sonnenfernste Punkt seiner Bahn. Woher es kam, weiß niemand.';
    sb.reise = { f, tauEnde: f.ende, sEnde: reiseS(f.ende * 86400), start: null, fertig: false, off: null, ende,
      korn: tau => new THREE.Vector3(...f.ort(tau)).addScaledVector(delta, Math.exp(-(((tau * 86400 * vgKm) / D) ** 2))) };
  }
  $('nochmal').hidden = !sb.reise;
}

// Reise-Uhr: s Sekunden Film → τ Sekunden zurück. Erst langsam (das Glühen), dann alle 1,15 s zehnmal so weit.
const reiseZeit = s => s < 0.9 ? 0.33 * s : 0.297 + 0.5 * (10 ** ((s - 0.9) / 1.15) - 1);
const reiseS = tauS => tauS <= 0.297 ? tauS / 0.33 : 0.9 + 1.15 * Math.log10((tauS - 0.297) / 0.5 + 1);
const HALTEN = 1.2; // so lange bleibt das Ende stehen, bevor die Übersicht kommt
const glatt = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const Y_ACHSE = new THREE.Vector3(0, 1, 0);
const V3 = a => new THREE.Vector3(...a);
const perPx = d => d * Math.tan(kamS.fov * Math.PI / 360) * 2 / innerHeight;
function dauerText(sek) {
  if (sek < 1.5) return 'eine Sekunde';
  if (sek < 90) return `${zahlDe(Math.round(sek))} Sekunden`;
  if (sek < 5400) return `${zahlDe(Math.round(sek / 60))} Minuten`;
  if (sek < 172800) return `${zahlDe(Math.round(sek / 3600))} Stunden`;
  const tg = sek / 86400; if (tg < 730) return `${zahlDe(Math.round(tg))} Tage`;
  const j = tg / 365.25; return `${zahlDe(j, j < 10 ? 1 : 0)} Jahre`;
}
const reiseLaeuft = () => !!(sb && sb.reise && sb.reise.start !== null && !sb.reise.fertig);
function setzeText(id, text) { const el = $(id); if (el.textContent !== text) el.textContent = text; }

function starteReise() {
  const r = sb.reise; r.start = performance.now(); r.fertig = false; r.off = null; r.nr = (r.nr || 0) + 1;
  sb.spurFill = 0; sb.offMixAb = 0; sb.erdeGleit = null; sb.Mstart = null; sb.offenAmEnde = false;
  sb.besuch = null; sb.besuchSofort = false;
  if (sb.objs.komet) { // Komet zurück an seinen Ort an diesem Tag
    sb.objs.komet.userData.stelle(sb.m.t);
    sb.objs.kometSchild.textContent = `${sb.objs.kometK.name} · Ort an diesem Tag`; sb.objs.kometSchild._w = 0;
  }
  $('karte').classList.remove('da'); $('karte').inert = true;
  setzeText('r1', ''); setzeText('r2', ''); $('reise').classList.add('da'); $('ueber').style.visibility = '';
}
function ueberspringen() {
  if (!reiseLaeuft()) return;
  sogBlitz();
  if (sb.besuch) { sb.besuch.ab = performance.now() - (B_AN + B_ZR + B_HALT) * 1000 - 50; return; }
  sb.besuchSofort = !!sb.objs.komet; // Überspringen heißt: gleich ans Ende, auch am Kometen vorbei
  sb.reise.start = performance.now() - (sb.reise.sEnde + HALTEN) * 1000 - 50;
}
$('ueber').addEventListener('click', ueberspringen);
$('nochmal').addEventListener('click', () => { if (sb && sb.reise && !reiseLaeuft()) { sogBlitz(); starteReise(); } });
function sogBlitz() {
  const s = $('sog'); s.style.setProperty('--x', '50%'); s.style.setProperty('--y', '50%');
  s.style.transition = 'none'; s.style.opacity = '1';
  requestAnimationFrame(() => requestAnimationFrame(() => { s.style.transition = 'opacity 1s ease-out'; s.style.opacity = '0'; }));
}

// Ein Bild der Reise: Korn, Erde, Mond am Ort von „vor τ“, Kamera fliegt mit. Gibt Ort des Korns + Blickziel zurück.
function reiseSchritt(dt, jetzt) {
  const r = sb.reise, m = sb.m, s = (jetzt - r.start) / 1000;
  const tauS = Math.min(reiseZeit(s), r.tauEnde * 86400), tau = tauS / 86400;
  const tE = m.t - tauS * 1000, Ep = V3(B.erdeOrt(tE));
  // Streifende Schnuppen (0,5 %): ohne die Erdanziehung zeigt der Rückflug anfangs leicht nach unten — nie unter die
  // gemessene Endhöhe sinken lassen, sonst taucht das Korn in die Erde (Prüffund 08.12., gemessen 8 von 1.702)
  const boden = B.ERDE_R + m.roh[m.I.hE] / B.AE_KM;
  const hebe = (P, E) => { const d = P.distanceTo(E); return d < boden ? P.sub(E).multiplyScalar(boden / d).add(E) : P; };
  const G = hebe(r.korn(tau), Ep);
  // Flugrichtung (rückwärts): nahe der Erde relativ zu ihr, weiter draußen relativ zur Sonne
  const dtau = Math.max(2 / 86400, tau * 0.02);
  const Ep2 = V3(B.erdeOrt(tE - dtau * 86400000)), G2 = hebe(r.korn(tau + dtau), Ep2);
  const dirRel = G2.clone().sub(Ep2).sub(G).add(Ep).normalize();
  const dirHel = G2.clone().sub(G).normalize();
  const dE = G.distanceTo(Ep), altKm = (dE - B.ERDE_R) * B.AE_KM;
  const bwd = dirRel.clone().lerp(dirHel, glatt(0.003, 0.05, dE)).normalize();
  const upR = G.clone().sub(Ep).normalize();
  const wB = glatt(0.006, 0.1, dE);                       // 0 = nahe der Erde (zurückschauen), 1 = draußen (nach vorn)
  const up = upR.clone().lerp(Y_ACHSE, wB).normalize();
  const seite = new THREE.Vector3().crossVectors(bwd, up).normalize();
  const c = Math.min(0.5, (1300 + 0.9 * altKm) / B.AE_KM); // Kameraabstand zum Korn (näher wird die Erdtextur grob)
  const dirA = bwd.clone().multiplyScalar(0.5).addScaledVector(upR, 0.3).addScaledVector(seite, 0.8).normalize();
  const dirB = bwd.clone().multiplyScalar(-0.7).addScaledVector(up, 0.6).addScaledVector(seite, 0.3).normalize();
  const ziel = dirA.lerp(dirB, wB).normalize();
  if (!r.off) r.off = ziel.clone(); else r.off.lerp(ziel, 1 - Math.exp(-dt * 2.5)).normalize();
  kamS.position.copy(G).addScaledVector(r.off, c);
  const L = G.clone().lerp(Ep, 0.5 * glatt(2500, 40000, altKm)).lerp(G.clone().addScaledVector(bwd, c * 0.15).addScaledVector(up, -c * 0.18), wB); // draußen: Korn in der oberen Bildhälfte (unten steht der Untertitel)
  kamS.up.copy(up); kamS.lookAt(L);
  kamS.near = Math.max(1e-10, c * 0.02); kamS.far = 1e4; sAbstand = c;

  // Erde in wahrer Lage: Ort, Drehung (Sternzeit, Schiefe, Präzession), Sonnenstand
  const ed = B.erdDrehung(tE), sp = B.sonnenpunkt(tE);
  erdeS.visible = true; erdeS.position.copy(Ep); erdeS.rotation.set(0, -B.praezession(tE) * D2R, 0);
  erdeKoerper.rotation.set(-ed.eps * D2R, ed.stern * D2R, 0);
  erdeKoerper.material.uniforms.sonne.value.set(...B.vektor(sp.lat, sp.lon));
  erdeS.updateMatrixWorld(true);
  erdeKoerper.material.uniforms.kam.value.copy(erdeKoerper.worldToLocal(kamS.position.clone()));
  const mo = Ep.clone().add(V3(B.mondGeo(tE)));
  mondS.visible = true; mondS.position.copy(mo); mondS.material.uniforms.sonne.value.copy(mo).negate().normalize();
  mondSp.visible = true; mondSp.position.copy(mo); mondSp.scale.setScalar(perPx(kamS.position.distanceTo(mo)) * 9);
  const dKE = kamS.position.distanceTo(Ep);
  sb.objs.erdeSp.position.copy(Ep); sb.objs.erdeSp.material.opacity = glatt(0.004, 0.03, dKE); // Lichtpunkt erst, wenn die Kugel winzig ist

  // Glühen, solange das Korn in der Lufthülle ist (rückwärts: es erlischt beim Aufsteigen)
  const hB = m.roh[m.I.hB], glut = 1 - glatt(hB, hB + 35, altKm);
  glutSp.visible = glut > 0.01;
  if (glutSp.visible) {
    glutSp.position.copy(G); glutSp.material.opacity = glut;
    glutSp.scale.setScalar(perPx(kamS.position.distanceTo(G)) * (90 + 25 * Math.sin(jetzt / 37)) * (0.4 + 0.6 * glut));
  }
  // Bahnen und ferne Lichter erst einblenden, wenn das Korn draußen ist — nahe der Erde ist es still und dunkel
  const fern = glatt(0.02, 0.25, dE);
  for (const o of sonnGruppe.children) {
    if (o.isLine && o !== sb.spur) o.material.opacity = o.userData.basis * fern;
    else if (o.isSprite && o !== sb.staub && o !== sb.objs.erdeSp) o.material.opacity = fern;
  }

  // Untertitel
  if (s < r.sEnde) {
    if (altKm < hB + 12) { setzeText('r1', `Es glüht, ${zahlDe(Math.max(0, altKm))} km über der Erde`); setzeText('r2', `${zahlDe(eintritt(m.roh[m.I.vg]), 1)} km/s`); }
    else { setzeText('r1', 'Rückwärts auf seiner Bahn'); setzeText('r2', `${dauerText(tauS)} zurück`); }
  } else { setzeText('r1', r.ende); setzeText('r2', `${dauerText(tauS)} zurück`); }

  if (s > r.sEnde + HALTEN) { if (sb.objs.komet) besuchStart(L, G); else uebergabe(L); }
  return { p: G, L, Ep, mo, dKE, altKm };
}

// ---------- Besuch beim Mutterkörper: hinfliegen, dann Zeitraffer bis zu seiner nächsten Sonnennähe ----------
const B_AN = 3.4, B_ZR = 7.5, B_HALT = 2.6; // Sekunden: Anflug, Zeitraffer, Stehen
const jahrMonat = ms => new Date(ms).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
// Nächste Sonnennähe nach t. kepler = wo die ungestörte Bahn (danach läuft das Bild) ihr Perihel hat;
// echt = Termin aus JPL Horizons mit Störungen (kometen.json tpNaechste). Die ungestörte Rechnung lag bei Halley
// ein halbes Jahr daneben (Januar 2062 statt 28.07.2061, Prüffund 08.12.) — angezeigt wird darum immer `echt`.
// Fehlt ein Horizons-Termin (Umlauf > 200 Jahre, z. B. Thatcher), ist er geschätzt → nur „etwa <Jahr>“.
function naechstePerihel(k, t) {
  const P = 365.25 * k.a ** 1.5, jd = t / 86400000 + 2440587.5, ms = j => (j - 2440587.5) * 86400000;
  const kepler = ms(k.tp + Math.ceil((jd - k.tp) / P) * P);
  const h = (k.tpNaechste || []).find(j => j > jd);
  return { kepler, echt: h ? ms(h) : kepler, geschaetzt: !h };
}
const sonnennaeheText = (BS, ms = BS.tP) => BS.geschaetzt ? 'etwa ' + new Date(ms).getFullYear() : jahrMonat(ms);
function besuchStart(L, G) {
  const k = sb.objs.kometK;
  const t0 = sb.m.t, np = naechstePerihel(k, t0), tP = np.kepler;
  // Bild läuft bis zum Kepler-Perihel, die angezeigte Uhr wird gleichmäßig auf den echten Termin gestreckt
  const anzeige = tk => t0 + (tk - t0) * (np.echt - t0) / Math.max(1, tP - t0);
  // Zeitraffer-Uhr: gleichmäßig im Logarithmus des Sonnenabstands (plus etwas Zeit), sonst rast der Komet nach Kepler
  // die letzten Wochen vor der Sonnennähe in einem einzigen Bild herunter
  const N = 600, uhr = [0]; let rAlt = null;
  for (let j = 0; j <= N; j++) {
    const o = B.koerperOrt(k, t0 + (tP - t0) * j / N), r = o ? Math.hypot(...o) : 1;
    if (j) uhr.push(uhr[j - 1] + Math.abs(Math.log(r / rAlt)) + 0.25 / N); rAlt = r;
  }
  const ges = uhr[N] || 1;
  const zeitBei = u => { const z = u * ges; let j = 1; while (j < N && uhr[j] < z) j++;
    const f = (z - uhr[j - 1]) / Math.max(1e-12, uhr[j] - uhr[j - 1]); return t0 + (tP - t0) * (j - 1 + Math.min(1, Math.max(0, f))) / N; };
  sb.besuch = { ab: performance.now(), P0: kamS.position.clone(), L0: L.clone(), G: G.clone(), t0, tP: np.echt, geschaetzt: np.geschaetzt, anzeige, zeitBei, d: 0 };
  if (sb.besuchSofort) { sb.besuch.ab -= (B_AN + B_ZR + B_HALT) * 1000 + 50; sb.besuchSofort = false; }
  erdeS.visible = mondS.visible = mondSp.visible = glutSp.visible = false;
  for (const o of sonnGruppe.children) { if (o.isLine && o !== sb.spur) o.material.opacity = o.userData.basis; else if (o.isSprite) o.material.opacity = 1; }
  for (const el of schilder.children) el.style.display = 'none';
}
function besuchSchritt(dt, jetzt) {
  const BS = sb.besuch, b = (jetzt - BS.ab) / 1000, k = sb.objs.kometK, ko = sb.objs.komet;
  const tK = BS.zeitBei(glatt(B_AN, B_AN + B_ZR, b));
  const z = ko.userData.stelle(tK);
  // Blick fast senkrecht auf die Ebene der Schweife (dort sieht man die Krümmung des Staubschweifs), Schweif mittig
  // Hochformat: der Schweif liegt quer, das Bild ist schmal → weiter weg, sonst stand der Kopf außerhalb (Prüffund 08.12., 390×844)
  const Lmax = Math.max(z.Li, z.Ld), dZiel = Math.max(0.01, 2.3 * Lmax * Math.max(1, 0.8 / kamS.aspect));
  // wächst der Schweif (nahe der Sonne schnell), sofort zurückweichen; nur das Herankommen ist träge — sonst lief
  // der Kopf im Hochformat aus dem Bild (Prüffund 08.12., Mellish bei 0,46 AE)
  BS.d = BS.d ? (dZiel > BS.d ? BS.d + (dZiel - BS.d) * (1 - Math.exp(-dt * 8)) : BS.d + (dZiel - BS.d) * (1 - Math.exp(-dt * 1.6))) : dZiel;
  const ziel = ko.position.clone().addScaledVector(z.anti, Math.min(Lmax, BS.d) * 0.38);
  const kamZiel = ziel.clone().addScaledVector(z.n, BS.d * 0.86).addScaledVector(z.anti, -BS.d * 0.22).addScaledVector(z.rueck, -BS.d * 0.3);
  const e = glatt(0, B_AN, b);
  // Anflug: über große Strecken gleichmäßig im Logarithmus des Abstands, sonst rast die Kamera am Anfang davon
  const weg = BS.P0.distanceTo(kamZiel), w = weg > 0.05 ? (Math.exp(e * Math.log(1 + weg / 0.05)) - 1) / (weg / 0.05) : e;
  kamS.position.lerpVectors(BS.P0, kamZiel, b < B_AN ? w : 1);
  kamS.up.copy(Y_ACHSE); kamS.lookAt(BS.L0.clone().lerp(ziel, glatt(0, B_AN * 0.55, b)));
  const dk = kamS.position.distanceTo(ko.position);
  kamS.near = Math.max(1e-7, dk * 0.002); kamS.far = 1e4; sAbstand = Math.min(dk, 3);
  const rT = zahlDe(z.r, z.r < 10 ? 2 : 0) + ' AE von der Sonne';
  const ohne = z.stark < 0.003 ? /* gleiche Schwelle wie im Shader: ab da ist nichts zu sehen */ (k.art === 'Komet' ? ' · gefroren, ohne Schweif' : ' · ein Asteroid, ohne Schweif') : '';
  if (b < B_AN) { setzeText('r1', `Zu ${k.name}`); setzeText('r2', `an diesem Tag ${rT}${ohne}`); }
  else if (b < B_AN + B_ZR) { setzeText('r1', `${k.name} im Zeitraffer bis zur Sonnennähe`); setzeText('r2', `${sonnennaeheText(BS, BS.anzeige(tK))} · ${rT}${ohne}`); }
  else {
    const sn = `Sonnennähe ${sonnennaeheText(BS)}`, aktiv = z.stark > 0.03;
    // Phaethon: nahe der Sonne ein schwacher, wohl gasförmiger Schweif (Natrium) — kein Staub, den er „verliert“
    setzeText('r1', !aktiv ? sn : k.art === 'Komet' ? `${sn}: so zieht er seine Spur` : `${sn}: nur ein schwacher Schweif`);
    setzeText('r2', `${rT}${aktiv ? (k.art === 'Komet' ? ' · Schweif nach Sonnenabstand geschätzt' : ' · Schweif überhöht gezeichnet') : ohne}`); }
  if (b > B_AN + B_ZR + B_HALT) {
    // Erde und Planeten bleiben am Tag der Schnuppe stehen, nur der Komet steht in seiner Sonnennähe → so sagen
    const el = sb.objs.kometSchild; el.textContent = `${k.name} · in seiner Sonnennähe ${sonnennaeheText(BS)}`;
    el.style.display = ''; el._w = el.offsetWidth;
    sb.besuch = null; uebergabe(ziel);
  }
  return { p: BS.G };
}

// Ende der Reise: Kamera geht nahtlos in die Übersicht über (gleiche Lage, dann gleitet sie hinaus)
function uebergabe(L) {
  const r = sb.reise; r.fertig = true; $('ueber').style.visibility = 'hidden';
  sZiel.copy(L); sZielZiel.set(0, 0, 0);
  const off = kamS.position.clone().sub(L); sAbstand = off.length();
  sAzi = Math.atan2(-off.z, off.x); sEle = Math.asin(Math.max(-1, Math.min(1, off.y / sAbstand)));
  sFrei = false; sStart = performance.now() - 8000;
  sb.laufAb = performance.now(); sb.offenAmEnde = r.f.offen; sb.Mstart = r.f.offen ? null : r.f.m0 - r.f.n * r.tauEnde;
  kamS.up.set(0, 1, 0);
  erdeS.visible = mondS.visible = mondSp.visible = glutSp.visible = false;
  for (const o of sonnGruppe.children) { if (o.isLine && o !== sb.spur) o.material.opacity = o.userData.basis; else if (o.isSprite) o.material.opacity = 1; }
  // die Erde läuft auf ihrer Bahn zum Treffpunkt vor (höchstens ein Umlauf)
  sb.erdeGleit = { ab: performance.now(), tau: r.tauEnde % 365.25 };
  sb.offMixAb = performance.now();
  const nr = r.nr; // nur DIESER Lauf darf die Karte zeigen, und nur solange die Bahnansicht noch steht (Prüffund 08.12.)
  setTimeout(() => { if (sb && sb.reise === r && r.fertig && r.nr === nr && ansicht === 'sonne' && !wechselt) zeigeKarte(); }, 3200);
}
function zeigeKarte() {
  $('reise').classList.remove('da');
  $('karte').classList.add('da'); $('karte').inert = false;
  $('zurueck').focus({ preventScroll: true });
}

function staubOrt(s) {
  const { bahn } = s;
  if (!s.gueltig) return s.erde;
  if (!s.offen) return new THREE.Vector3(...B.ortBeiNu(bahn, B.nuAusM(bahn.e, (s.Mstart ?? s.M0) - 360 * s.lauf / s.T)));
  // offen: rückwärts entlang der Bahn bis 8 AE, dann stehen bleiben — gleichmäßig in der (hyperbolischen) mittleren
  // Anomalie, also mit Keplers Tempo-Verhältnis: nahe der Sonne schnell, draußen langsam
  const nuMax = Math.acos(Math.max(-1, Math.min(1, (bahn.q * (1 + bahn.e) / 8 - 1) / bahn.e))) / Math.PI * 180;
  const m0 = B.mOffenAusNu(bahn.e, s.nuT), m1 = B.mOffenAusNu(bahn.e, -nuMax);
  const nu = B.nuOffenAusM(bahn.e, m0 + (m1 - m0) * Math.min(1, s.lauf / s.T));
  return new THREE.Vector3(...B.ortBeiNu(bahn, Math.max(-nuMax, nu)));
}

let sOff = { x: 0, y: 0 }, eOff = { x: 0, y: 0 }; // Bildversatz der Kameras (Platz für Text links), aus groesse()
function sonnBild(dt) {
  if (!sb) return;
  const jetzt = performance.now(), verg = (jetzt - sStart) / 1000;
  erdeMat.uniforms.zeit.value = zeitE;
  const reist = reiseLaeuft();
  let p, rs = null;
  if (reist) { rs = sb.besuch ? besuchSchritt(dt, jetzt) : reiseSchritt(dt, jetzt); p = rs.p; }
  else {
    sb.lauf = sb.offenAmEnde ? sb.T : Math.max(0, (jetzt - sb.laufAb) / 1000) * (leise ? 0 : 1);
    // Kamera: erst an der Erde, dann hinaus; nach ~7 s ggf. weiter, damit die Kometenbahn ganz ins Bild passt
    if (!sFrei) { sAbstandZiel = (verg > 7 ? sb.R2 : sb.R1) * 2.1 * Math.max(1, 0.75 / kamS.aspect) * (schmal ? 1.3 : 1); sAzi += dt * 0.025; }
    const fz = 1 - Math.exp(-dt * (verg < 3 ? 1.1 : 0.7));
    sAbstand += (sAbstandZiel - sAbstand) * fz;
    sZiel.lerp(sZielZiel, 1 - Math.exp(-dt * 0.9));
    kamS.position.set(Math.cos(sAzi) * Math.cos(sEle), Math.sin(sEle), -Math.sin(sAzi) * Math.cos(sEle)).multiplyScalar(sAbstand).add(sZiel);
    kamS.lookAt(sZiel);
    kamS.near = Math.max(0.0005, sAbstand * 0.01); kamS.far = Math.max(1e4, sAbstand * 40);
    p = staubOrt(sb);
    if (sb.erdeGleit) { // nach der Reise: Erde läuft auf ihrer Bahn zum Treffpunkt vor
      const k = glatt(0, 1, (jetzt - sb.erdeGleit.ab) / 3500);
      sb.objs.erdeSp.position.set(...B.erdeOrt(sb.m.t - sb.erdeGleit.tau * 86400000 * (1 - k)));
      if (k >= 1) sb.erdeGleit = null;
    }
  }
  // Bildversatz: während der Reise mittig, danach gleitet er zurück (Platz für die Karte)
  const mix = reist ? 0 : sb.offMixAb ? glatt(0, 1, (jetzt - sb.offMixAb) / 2200) : 1;
  kamS.setViewOffset(innerWidth, innerHeight, sOff.x * mix, sOff.y * mix, innerWidth, innerHeight);
  kamS.updateProjectionMatrix();
  // Größen in Bildschirm-Anteilen halten
  sonnGruppe.traverse(o => { if (o.isSprite && o.userData.gr) o.scale.setScalar(Math.max(o.userData.gr * Math.min(sAbstand, 3) * 0.6, perPx(o.position.distanceTo(kamS.position)) * (o.userData.gr > 0.02 ? 16 : 11))); });
  sonneSp.scale.setScalar(reist ? perPx(kamS.position.length()) * 110 : Math.max(0.25, perPx(sAbstand) * 120));
  // Staubkorn + Spur (relativ zum Korn gespeichert, siehe baueSonnensystem)
  sb.staub.position.copy(p);
  sb.staub.material.opacity = 0.6 + 0.4 * Math.sin(verg * 5);
  const sa = sb.spurAbs, sp = sb.spurPos;
  sa.copyWithin(3, 0, (sb.spurN - 1) * 3); sa[0] = p.x; sa[1] = p.y; sa[2] = p.z;
  if (sb.spurFill < sb.spurN) { for (let k = sb.spurFill; k < sb.spurN; k++) { sa[k * 3] = p.x; sa[k * 3 + 1] = p.y; sa[k * 3 + 2] = p.z; } sb.spurFill = sb.spurN; }
  for (let k = 0; k < sb.spurN * 3; k += 3) { sp[k] = sa[k] - p.x; sp[k + 1] = sa[k + 1] - p.y; sp[k + 2] = sa[k + 2] - p.z; }
  sb.spur.position.copy(p);
  for (let k = 0; k < sb.spurN; k++) { const a = (1 - k / sb.spurN) ** 1.6; sb.spurFarbe.set([1.0 * a, 0.82 * a, 0.55 * a], k * 3); }
  sb.spurG.attributes.position.needsUpdate = true; sb.spurG.attributes.color.needsUpdate = true;
  // Komet: Teilchen wandern, Kern/Koma in Bildschirmgröße
  if (sb.objs.komet) sb.objs.komet.userData.bild(zeitE, kamS);
  // Schilder: nach Wichtigkeit setzen (Staubkorn, Komet, Erde, Sonne, Rest); wer ein schon gesetztes Schild
  // oder die Karte überdecken würde, bleibt aus. Am Bildrand wird das Schild nach innen geschoben.
  const R = sAbstand;
  const belegt = [];
  if ($('karte').classList.contains('da')) { const r = $('karte').getBoundingClientRect(); belegt.push({ l: r.left, r: r.right, t: r.top, b: r.bottom }); }
  const setze = (el, pos, versatz = 14, sichtbar = true) => {
    const s = bildschirm(pos, kamS);
    let an = sichtbar && s.z < 1 && s.x > 8 && s.x < innerWidth - 8 && s.y > 8 && s.y < innerHeight - 8;
    if (an) {
      const w = el._w || 60, h = 18, seit = w / 2 + 12;
      an = false;
      for (const [dx, dy] of [[0, -versatz], [seit, 0], [-seit, 0], [0, Math.abs(versatz) + 4]]) { // oben, rechts, links, unten
        const x = Math.min(innerWidth - 8 - w / 2, Math.max(8 + w / 2, s.x + dx)), y = s.y + dy;
        const r = { l: x - w / 2 - 4, r: x + w / 2 + 4, t: y - h / 2, b: y + h / 2 };
        if (y < 8 || y > innerHeight - 8 || belegt.some(b => r.l < b.r && r.r > b.l && r.t < b.b && r.b > b.t)) continue;
        belegt.push(r); el.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; an = true; break;
      }
    }
    el.style.display = an ? '' : 'none';
  };
  if (reist && (sb.besuch || !rs.Ep)) { for (const el of schilder.children) el.style.display = 'none'; return; } // Besuch: nur Untertitel
  if (reist) {
    // Reise: nur Korn, Erde, Mond beschriften (Planeten erst in der Übersicht)
    setze(sb.staubSchild, p, 18, rs.altKm > 3000);
    for (const o of sb.objs.schilder) {
      const istErde = o.el.textContent === 'Erde';
      setze(o.el, istErde ? rs.Ep : o.pos, 22, istErde && rs.dKE > 0.0015 && rs.dKE < 0.4);
    }
    setze(sb.objs.mondSchild, rs.mo, 14, rs.dKE < 0.03 && rs.altKm > 20000);
    return;
  }
  sb.objs.mondSchild.style.display = 'none';
  setze(sb.staubSchild, p, 18, verg > 1.2);
  const rang = o => o.el.classList.contains('komet') ? 0 : o.el.textContent === 'Erde' ? 1 : o.unten ? 2 : 3;
  for (const o of [...sb.objs.schilder].sort((a, b) => rang(a) - rang(b)))
    setze(o.el, o.pos, o.unten ? -22 : (o.versatz || 14), o.min === 0 || (o.min > R * 0.05 && o.min < R * 2.5));
}

// ---------- Bahnkarte ----------
let wahlK = -1, wechselt = false, spielteVorher = true;
// Während der 450-ms-Blende wird kein zweiter Wechsel angenommen (Doppelklick, Escape mitten im Übergang)
let sturz = null, vorSturz = null;
function oeffneBahn(k) {
  if (wechselt || ansicht !== 'erde') return;
  wechselt = true; spielteVorher = angehaltenVonMir || spielt; angehaltenVonMir = false; hinZiel = null;
  schliesseWahl();
  const m = M[k]; wahlK = k; uni.uWahl.value = k;
  ladeDetail(m.roh[m.I.latE], m.roh[m.I.lonE]); // scharfe Erde für den Sturz und den Anfang der Reise
  setzeSpiel(false); $('tipp').classList.add('weg');
  baueSonnensystem(m); fuelleKarte(m);
  vorSturz = { blick: blick.clone(), zoom, zoomZiel, uT };
  for (const id of ['kopf', 'fuss', 'tipp']) $(id).style.visibility = 'hidden';
  document.querySelector('.leiste').style.visibility = 'hidden';
  if (!sb.reise) { // ohne Bewegung (reduzierte Bewegung) oder ohne gültige Bahn: Blende wie bisher
    $('blende').classList.add('an');
    setTimeout(zeigeSonne, leise ? 0 : 450);
    return;
  }
  // Sturz: die Kamera fällt in die Schnuppe hinein, während sie glüht
  uT = Math.max(0, m.aT - DUR * 0.1);
  sturz = { m, ab: performance.now(), blick0: blick.clone(), dist0: kamE.position.length(), uT0: uT };
  const s = $('sog'); s.style.transition = 'none'; s.style.opacity = '0';
}
function sturzSchritt(jetzt) {
  const k = Math.min(1, (jetzt - sturz.ab) / 1700), e = k * k * (3 - 2 * k), m = sturz.m;
  uT = sturz.uT0 + k * DUR * 1.05;                       // der Strich brennt, während wir hineinfallen
  const P = m.A.clone().lerp(m.E, Math.min(1, Math.max(0, (uT - m.aT) / DUR)));
  blick.copy(sturz.blick0).lerp(P.clone().normalize(), glatt(0, 0.75, k)).normalize();
  const nah = P.length() + 0.045;
  kamE.position.copy(blick).multiplyScalar(nah + (sturz.dist0 - nah) * (1 - k ** 2.4));
  kamE.lookAt(new THREE.Vector3().lerp(P, glatt(0.15, 1, k)));
  kamE.setViewOffset(innerWidth, innerHeight, eOff.x * (1 - e), eOff.y * (1 - e), innerWidth, innerHeight);
  kamE.near = 0.004; kamE.updateProjectionMatrix();
  const s = bildschirm(P, kamE), sog = $('sog');
  sog.style.setProperty('--x', s.x.toFixed(0) + 'px'); sog.style.setProperty('--y', s.y.toFixed(0) + 'px');
  sog.style.opacity = (k ** 3.2).toFixed(3);
  const z = 9 * k ** 4; // es rüttelt kurz vor dem Eintauchen
  canvas.style.transform = z > 0.3 ? `translate(${((Math.random() - 0.5) * z).toFixed(1)}px,${((Math.random() - 0.5) * z).toFixed(1)}px)` : '';
  if (k >= 1) {
    sturz = null; canvas.style.transform = ''; sog.style.opacity = '1';
    zeigeSonne();
    requestAnimationFrame(() => requestAnimationFrame(() => { sog.style.transition = 'opacity 1.1s ease-out'; sog.style.opacity = '0'; }));
  }
}
function zeigeSonne() {
  ansicht = 'sonne'; document.body.dataset.ansicht = 'sonne';
  $('blende').classList.remove('an');
  if (sb.reise) starteReise(); else zeigeKarte();
  wechselt = false;
}
function zurErde() {
  if (wechselt || ansicht !== 'sonne') return;
  wechselt = true;
  $('karte').classList.remove('da'); $('karte').inert = true; $('reise').classList.remove('da'); $('blende').classList.add('an');
  setTimeout(() => {
    ansicht = 'erde'; document.body.dataset.ansicht = 'erde'; schilder.replaceChildren(); sb = null;
    erdeS.visible = mondS.visible = mondSp.visible = glutSp.visible = false; kamS.up.set(0, 1, 0);
    if (vorSturz) { blick.copy(vorSturz.blick); zoom = vorSturz.zoom; zoomZiel = vorSturz.zoomZiel; uT = vorSturz.uT; vorSturz = null; }
    groesse(); // Bildversatz + Nahgrenze der Erdkamera wie vorher
    for (const id of ['kopf', 'fuss']) $(id).style.visibility = '';
    document.querySelector('.leiste').style.visibility = '';
    uni.uWahl.value = -1; wahlK = -1;
    $('blende').classList.remove('an'); setzeSpiel(spielteVorher); // wer vorher angehalten hatte, findet es wieder angehalten vor
    wechselt = false;
  }, leise ? 0 : 450);
}
$('zurueck').addEventListener('click', zurErde);
// Für die Android-App: Zurück-Taste. true = die Seite hat etwas geschlossen, false = App darf sich schließen.
window.__zurueck = () => {
  if ($('wahl').classList.contains('da')) { schliesseWahl(); return true; }
  if (ansicht === 'sonne') { if (!wechselt) zurErde(); return true; }
  return false;
};
addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('wahl').classList.contains('da')) { schliesseWahl(); return; }
  if (e.key === 'Escape' && ansicht === 'sonne') zurErde();
  if (e.key === ' ' && ansicht === 'erde' && (e.target === document.body || e.target === zeitEl)) { e.preventDefault(); setzeSpiel(!spielt); }
});

function vergleichMasse(kg) {
  if (!Number.isFinite(kg)) return null;
  const mg = kg * 1e6;
  if (mg < 0.5) return 'leichter als ein Sandkorn';
  if (mg < 5) return 'etwa wie ein Sandkorn';
  if (mg < 60) return 'etwa wie ein Reiskorn';
  if (mg < 300) return 'etwa wie eine Linse';
  if (mg < 1000) return 'etwa wie eine Erbse';
  return 'schwerer als ein Gramm — eine helle Feuerkugel';
}
function reichweite(Q) {
  const P = B.PLANETEN; if (Q < P[1].a) return 'bleibt innerhalb der Venusbahn';
  for (let k = P.length - 1; k >= 0; k--) if (Q >= P[k].a) return k === P.length - 1 ? 'reicht weit hinaus, über die Neptunbahn' : `reicht hinaus bis hinter die Bahn ${GEN_PLANET[P[k].name] || 'von ' + P[k].name}`;
  return '';
}
function fuelleKarte(m) {
  const z = m.roh, I = m.I, g = n => z[I[n]];
  const laender = (g('laender') || '').split(',').filter(Boolean).map(regionName);
  const lat = g('latE'), lon = g('lonE');
  $('kTitel').textContent = !m.code ? 'Ein Einzelgänger'
    : (DEUTSCH[m.code] || IAU[m.code]) ? `Eine ${stromName(m.code).replace(/n$/, '')}` : `Aus einem kleinen Strom (${m.code})`;
  $('kWo').textContent = `${zeitDe(m.t)} Uhr · über ${zahlDe(Math.abs(lat), 1)}° ${lat >= 0 ? 'N' : 'S'}, ${zahlDe(Math.abs(lon), 1)}° ${lon >= 0 ? 'O' : 'W'}` +
    (laender.length ? ` · gefilmt von ${g('stat') || 'mehreren'} Kameras in ${laender.join(', ').replace(/, ([^,]*)$/, ' und $1')}` : '');
  const w = [];
  const v = eintritt(g('vg'));
  if (Number.isFinite(v)) w.push(['Tempo', `${zahlDe(v, 1)} km/s · ${zahlDe(Math.round(v * 3600 / 1000) * 1000)} km/h beim Eintritt in die Lufthülle`]);
  if (Number.isFinite(g('hB'))) w.push(['Glühte', `von ${zahlDe(g('hB'))} bis ${zahlDe(g('hE'))} km Höhe` + (g('dauer') > 0 ? `, ${zahlDe(g('dauer'), 1)} s lang` : '')]);
  if (Number.isFinite(g('mag'))) w.push(['Helligkeit', `${zahlDe(g('mag'), 1)} mag${g('mag') <= -4 ? ' · Feuerkugel' : g('mag') <= 0 ? ' · heller als die meisten Sterne' : ''}`]);
  const mv = vergleichMasse(g('masse')); if (mv) w.push(['Masse', `${g('masse') * 1e6 < 1 ? zahlDe(g('masse') * 1e6, 2) : zahlDe(g('masse') * 1e6, 0)} mg, ${mv} (geschätzt)`]);
  $('kWerte').replaceChildren(...w.flatMap(([a, b]) => [Object.assign(document.createElement('dt'), { textContent: a }), Object.assign(document.createElement('dd'), { textContent: b })]));
  const a = g('a'), e = g('e'), i = g('i'), q = g('q');
  let s1 = '';
  if (!(e < 1) || !(a > 0)) s1 = 'Die gemessene Bahn ist offen (Exzentrizität ≥ 1). Das ist meist Messunsicherheit bei so kurzen Spuren — über die Herkunft sagt es nichts. Gezeigt ist das Stück bis 8 AE.';
  else {
    const T = B.umlaufJahre(a);
    s1 = `Vor dem Aufglühen zog dieses Staubkorn in ${T < 2 ? zahlDe(T * 12, 0) + ' Monaten' : zahlDe(T, T < 10 ? 1 : 0) + ' Jahren'} einmal um die Sonne. ` +
      `Es kam ihr bis ${zahlDe(q, 2)} AE nahe und ${reichweite(a * (1 + e))}.` + (i > 90 ? ' Es lief gegen die Richtung der Planeten — darum traf es die Erde so schnell.' : '');
  }
  $('kSatz1').textContent = s1;
  const k = KOMET[m.code];
  $('kSatz2').textContent = k ? `Es gehört zum Strom der ${genitiv(stromName(m.code))}: Staub, den ${k.art === 'Komet' ? 'der Komet' : 'der Asteroid'} ${k.name} auf seiner Bahn verliert. Seine Bahn leuchtet türkis.` :
    m.code ? 'Für diesen Strom ist kein Mutterkörper sicher bekannt.' : 'Keinem bekannten Strom zugeordnet: ein Einzelgänger aus dem Staub, der überall zwischen den Planeten treibt.';
  $('kKlein').textContent = ['Bahn gemessen vom Global Meteor Network', 'Planeten aus Bahnelementen nach Standish (JPL)',
    ...(k ? [`${k.art === 'Komet' ? 'Kometenbahn' : 'Bahn des Mutterkörpers'}: JPL Small-Body Database`] : [])].join(' · ') +
    '. Bahnen und Abstände maßstäblich, die Punkte viel zu groß. Der Lichtpunkt läuft mit Keplers Tempo: nahe der Sonne schnell, draußen langsam.' +
    (k ? (k.art === 'Komet' ? ` Schweif von ${k.name}: Länge und Helligkeit grob nach dem Sonnenabstand geschätzt, Kern und Koma viel zu groß.`
      : ` ${k.name} zeigt nur ganz nahe der Sonne einen schwachen, kurzen Schweif (vermutlich Gas, kein Staub); hier etwa vierfach verlängert, damit man ihn sieht.`) +
      (sb && sb.reise ? ' Am Ende der Reise läuft er im Zeitraffer bis zu seiner nächsten Sonnennähe: das Bild folgt der ungestörten Bahn, der genannte Termin stammt aus JPL Horizons (mit der Anziehung der Planeten)' +
        ((k.tpNaechste || []).length ? '.' : '; für diesen Kometen gibt es dort keinen, darum nur ungefähr.') : '') : '') +
    (sb && sb.reise ? ' Die Reise zurück folgt der ungestörten Bahn um die Sonne (ohne die Anziehung von Erde und Planeten); Erde und Mond stehen jeweils an ihrem Ort von damals, in wahrer Größe.' : '');
}

// ---------- Hauptschleife ----------
let letzte = performance.now(), zeitE = 0, folge = 0;
const folgeZiel = new THREE.Vector3().copy(blick);
// Mitte der dichtesten Gruppe (Nachbarn im Umkreis ~25°), nicht der Schwerpunkt: Europa + Neuseeland ergäbe sonst Asien
function dichteste(liste) {
  if (liste.length < 3) return null;
  const pr = liste.length > 300 ? liste.filter((_, k) => k % Math.ceil(liste.length / 300) === 0) : liste;
  let best = null, bn = 0;
  for (const a of pr) { let n = 0; for (const b of pr) if (a.dot(b) > 0.9 * a.length() * b.length()) n++; if (n > bn) { bn = n; best = a; } }
  const c = new THREE.Vector3(); for (const b of pr) if (best.dot(b) > 0.9 * best.length() * b.length()) c.add(b);
  return c.normalize();
}
function folgen() {
  // Kamera zieht langsam dorthin, wo gerade Schnuppen fallen (wenn niemand selbst dreht)
  const neu = [];
  for (let k = 0; k < M.length; k++) { const p = (uT - M[k].aT) / DUR; if (p < 0) break; if (p < GLUT * 0.6) neu.push(M[k].E); }
  const c = dichteste(neu);
  if (c) { c.y = Math.max(-0.8, Math.min(0.8, c.y)); folgeZiel.copy(c.normalize()); }
}
function bild(jetztMs) {
  const dt = Math.min(0.1, (jetztMs - letzte) / 1000); letzte = jetztMs; zeitE += dt;
  detail.mix.value += (detZiel - detail.mix.value) * (1 - Math.exp(-dt * 3)); // neuer Flicken blendet weich ein
  if (ansicht === 'erde') {
    // nah herangeholt: scharfe Karte für die Bildmitte nachladen
    if (zoom > 2 && !sturz && (bild.det = (bild.det || 0) + dt) > 0.6) { bild.det = 0; ladeDetail(...latLon(blick)); }
    if (spielt && !scrubbt && !sturz) { uT += dt; if (uT > LOOP + 3) uT = 0; }
    if (sturz) sturzSchritt(jetztMs);
    uni.uT.value = uT; uni.uZoom.value = zoom;
    const tD = t0 + Math.min(LOOP, uT) / LOOP * (t1 - t0);
    const sp = B.sonnenpunkt(tD); sonne.set(...B.vektor(sp.lat, sp.lon));
    if (!sturz && ansicht === 'erde') {
      if ((folge += dt) > 0.4) { folge = 0; if (jetztMs > freiBis) folgen(); }
      if (hinZiel) { // nach einem Tipp in ein Gedränge: dorthin drehen
        blick.lerp(hinZiel, 1 - Math.exp(-dt * 4)).normalize();
        if (blick.dot(hinZiel) > 0.99995) hinZiel = null;
      } else if (jetztMs > freiBis && !leise) blick.lerp(folgeZiel, 1 - Math.exp(-dt * 0.12)).normalize();
      zoom += (zoomZiel - zoom) * (1 - Math.exp(-dt * 6));
      kamE.position.copy(blick).multiplyScalar(1 + (ABSTAND - 1) / zoom);
      kamE.lookAt(0, 0, 0);
      kamE.near = Math.max(0.01, (1 + (ABSTAND - 1) / zoom - 1) * 0.3); kamE.updateProjectionMatrix();
    }
    erdeMat.uniforms.kam.value.copy(kamE.position); erdeMat.uniforms.zeit.value = zeitE;
    sterneE.material.uniforms.zeit.value = zeitE;
    zeigeZeit();
    renderer.render(erdSzene, kamE);
  } else {
    sterneS.material.uniforms.zeit.value = zeitE;
    sonnBild(dt);
    renderer.render(sonnSzene, kamS);
  }
  requestAnimationFrame(bild);
}

// ---------- Start ----------
(async () => {
  try {
    [daten] = await Promise.all([ladeDaten(),
      json('data/kometen.json').then(k => { KOMET = k.koerper; }).catch(() => {}),
      json('data/stroeme.json').then(s => { IAU = s.stroeme; }).catch(() => {})]);
    baueSchnuppen(); baueGeometrie(); baueZeitleiste(); baueStroeme();
    $('von').textContent = `von ${zahlDe(M.length)} Sternschnuppen`;
    $('stand').textContent = `Stand der Daten: ${zeitDe(t1)} Uhr${daten.ersatz ? ' (älterer Stand)' : ''}`;
    groesse(); setzeSpiel(spielt);
    // Start dort, wo am meisten los ist
    { const c = dichteste(M.filter(m => m.aT < 12).map(m => m.E)) || dichteste(M.map(m => m.E)); if (c) { blick.copy(c); folgeZiel.copy(c); } }
    // gleich dorthin, wo zur Startzeit Schnuppen fallen
    folgen(); blick.copy(folgeZiel);
    $('laden').classList.add('weg');
    setTimeout(() => $('tipp').classList.add('weg'), 25000);
    requestAnimationFrame(bild);
    window.__stern = { M, uni, renderer, erdSzene, oeffneBahn, zurErde, setzeUT: v => { uT = v; }, setzeSpiel, waehleStrom, zoom: z => { zoomZiel = zoom = z; }, blick: (la, lo) => { blick.set(...B.vektor(la, lo)); freiBis = performance.now() + 1e9; },
      tippe, kandidaten, ueberspringen, reise: () => sb && sb.reise, bildschirmVon: k => { const m = M[k], p = Math.min(1, (uT - m.aT) / DUR); return bildschirm(m.A.clone().lerp(m.E, p), kamE); } };
  } catch (err) {
    $('laden').innerHTML = '';
    $('laden').append(Object.assign(document.createElement('span'), { className: 'fehler', textContent: 'Die Sternschnuppen konnten gerade nicht geladen werden. Bitte später noch einmal versuchen.' }));
    console.error(err);
  }
})();
