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
const erdeMat = new THREE.ShaderMaterial({
  uniforms: { tag: { value: tex('tag_' + K) }, nacht: { value: tex('nacht_' + K) }, wolken: { value: tex('wolken_2k', true) },
    sonne: { value: sonne }, kam: { value: new THREE.Vector3() }, zeit: { value: 0 } },
  vertexShader: `varying vec3 vN; varying vec2 vUv;
    void main(){ vN = normalize(position); vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tag; uniform sampler2D nacht; uniform sampler2D wolken; uniform vec3 sonne; uniform vec3 kam; uniform float zeit;
    varying vec3 vN; varying vec2 vUv;
    void main(){
      vec3 n = normalize(vN);
      float s = dot(n, sonne);
      vec3 tagF = texture2D(tag, vUv).rgb * (0.30 + 0.62 * smoothstep(-0.04, 0.5, s));
      vec3 nachtF = texture2D(nacht, vUv).rgb * vec3(1.0, 0.80, 0.52) * 1.35 + vec3(0.012, 0.018, 0.05);
      float tag = smoothstep(-0.10, 0.08, s);
      vec3 f = mix(nachtF, tagF, tag);
      vec2 wUv = vUv + vec2(fract(zeit / 3000.0), 0.0);
      float wc = smoothstep(0.2, 0.9, texture2D(wolken, wUv).r);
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
  const st = [[12, [1.0, 0.45, 0.16]], [26, [1.0, 0.78, 0.48]], [40, [1.0, 0.95, 0.86]], [56, [0.62, 0.94, 1.0]], [72, [0.52, 0.70, 1.0]]];
  if (!(vg > st[0][0])) return st[0][1];
  for (let k = 1; k < st.length; k++) if (vg <= st[k][0]) {
    const [a, fa] = st[k - 1], [b, fb] = st[k], u = (vg - a) / (b - a); return fa.map((x, j) => x + (fb[j] - x) * u);
  }
  return st[st.length - 1][1];
};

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
const uni = { uT: { value: 0 }, uDur: { value: DUR }, uSel: { value: -1 }, uPx: { value: PX }, uAufl: { value: new THREE.Vector2(1, 1) }, uGlut: { value: GLUT }, uWahl: { value: -1 }, uZoom: { value: 1 } };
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
  const kopfzeilen = `uniform float uT, uDur, uSel, uPx, uGlut, uWahl, uZoom; uniform vec2 uAufl;
    attribute vec3 aA, aB; attribute float aT, aHell, aCode, aI; attribute vec3 aFarbe;
    float auswahl(){ if (uWahl >= 0.0) return abs(aI - uWahl) < 0.5 ? 1.6 : 0.10; return (uSel < 0.0 || abs(aCode - uSel) < 0.5) ? 1.0 : 0.10; }`;
  const strich = new THREE.Mesh(g, new THREE.ShaderMaterial({
    // DoubleSide: die Vierecke werden im Shader quer zur Bildschirmrichtung aufgespannt, ihre Drehrichtung ist fest
    // "falsch herum" — mit FrontSide verwarf die Grafikkarte ALLE Striche (gemessen 08.12.)
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: kopfzeilen + `attribute vec2 aEcke; varying vec2 vE; varying vec3 vF; varying float vH, vK, vAkt, vGl, vS;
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
        vAkt = smoothstep(0.0, 0.05, p) * (1.0 - smoothstep(1.0, 1.7, p));
        float g = clamp((p - 1.0) / uGlut, 0.0, 1.0);
        vGl = smoothstep(0.3, 1.0, p) * (1.0 - g) * (1.0 - g);
        vS = auswahl();
      }`,
    fragmentShader: `varying vec2 vE; varying vec3 vF; varying float vH, vK, vAkt, vGl, vS;
      void main(){
        float q = vE.x;
        float hinter = (1.0 - vE.y) * vK;                  // Abstand hinter dem Kopf, in Spurlängen
        float heiss = exp(-hinter / 0.2);
        float glow = exp(-q * q * 6.0), kern = exp(-q * q * 46.0), fein = exp(-q * q * 28.0);
        vec3 aktiv = (vF * glow * 0.9 + vec3(1.0, 0.98, 0.94) * kern * heiss) * heiss * vAkt * (0.4 + 0.8 * vH);
        vec3 spur = vF * fein * smoothstep(0.0, 0.5, vE.y) * vGl * (0.16 + 0.16 * vH);
        vec3 f = (aktiv + spur) * vS;
        gl_FragColor = vec4(f, 1.0);
      }`
  }));
  strich.frustumCulled = false; erdSzene.add(strich);

  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pB.slice(), 3));
  for (const [n2, a, s] of [['aA', pA, 3], ['aB', pB, 3], ['aT', pT, 1], ['aHell', pH, 1], ['aFarbe', pF, 3], ['aCode', pC, 1], ['aI', pI, 1]])
    pg.setAttribute(n2, new THREE.BufferAttribute(a, s));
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
          vA = (0.45 * blitz + feuer) * s; vK = 1.0;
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
        gl_FragColor = vec4(mix(vF, vec3(1.0), kern) * (glow + kern), vA * glow);
      }`
  }));
  koepfe.frustumCulled = false; erdSzene.add(koepfe);
}

// ---------- Erd-Kamera + Gesten ----------
let blick = new THREE.Vector3(...B.vektor(38, 8)).normalize(), freiBis = 0;
let zoom = 1, zoomZiel = 1, ABSTAND = 4, versatzY = 0, schmal = false;
const ZMAX = 4;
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
    kamE.setViewOffset(w, h, 0, versatzY, w, h);
  } else {
    ABSTAND = 4.25;
    kamE.setViewOffset(w, h, -w * 0.15, h * 0.02, w, h);
  }
  kamE.updateProjectionMatrix();
  kamS.clearViewOffset(); kamS.setViewOffset(w, h, schmal ? 0 : -w * 0.14, schmal ? h * 0.2 : 0, w, h); kamS.updateProjectionMatrix();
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
  const f = finger.get(e.pointerId); if (!f) return;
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
  if (druck && e.type === 'pointerup' && druck.weg < 10 && performance.now() - druck.t < 600 && ansicht === 'erde') waehle(e.clientX, e.clientY);
  druck = null;
};
canvas.addEventListener('pointerup', loslassen); canvas.addEventListener('pointercancel', loslassen);

// Antippen: nächste sichtbare Schnuppe am Bildschirm (Kopf oder Nachglühen)
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
function bildschirm(v, kam) { tmp.copy(v).project(kam); return { x: (tmp.x + 1) / 2 * innerWidth, y: (1 - tmp.y) / 2 * innerHeight, z: tmp.z }; }
function waehle(x, y) {
  const uT = uni.uT.value, max = (schmal ? 34 : 26) ** 2, kp = kamE.position.clone().normalize();
  // sichtbar ist ein Punkt der Kugel, wenn cos(Winkel zur Blickachse) > 1/Kameraabstand (Horizont);
  // Schnuppen liegen etwas über der Oberfläche und sind dadurch knapp hinter dem Rand noch zu sehen — passt
  const horizont = 1 / kamE.position.length();
  let best = null, bd = max;
  for (let k = 0; k < M.length; k++) {
    const m = M[k], p = (uT - m.aT) / DUR;
    if (p < 0) break;
    if (p > 1 + GLUT) continue;
    if (uni.uSel.value >= 0 && m.ci !== uni.uSel.value) continue;
    tmp2.copy(m.A).lerp(m.E, Math.min(1, p));
    if (tmp2.clone().normalize().dot(kp) < horizont) continue; // Rückseite
    const s = bildschirm(tmp2, kamE), d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  if (best !== null) oeffneBahn(best);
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
$('spiel').addEventListener('click', () => setzeSpiel(!spielt));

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
const kometTex = (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
  const v = g.createLinearGradient(0, 40, 0, 256); v.addColorStop(0, 'rgba(160,255,230,.85)'); v.addColorStop(1, 'rgba(120,220,255,0)');
  g.fillStyle = v; g.beginPath(); g.moveTo(32 - 9, 40); g.quadraticCurveTo(32, 250, 32, 256); g.quadraticCurveTo(32, 250, 32 + 9, 40); g.fill();
  const k = g.createRadialGradient(32, 36, 0, 32, 36, 30); k.addColorStop(0, 'rgba(255,255,255,1)'); k.addColorStop(0.25, 'rgba(190,255,236,.8)'); k.addColorStop(1, 'rgba(140,240,220,0)');
  g.fillStyle = k; g.fillRect(0, 0, 64, 72);
  const t = new THREE.CanvasTexture(c); return t;
})();

function bahnLinie(b, farbe, deckkraft, nuVon = -180, nuBis = 180, schritte = 512) {
  const pts = [];
  for (let k = 0; k <= schritte; k++) { const o = B.ortBeiNu(b, nuVon + (nuBis - nuVon) * k / schritte); if (o.every(Number.isFinite)) pts.push(new THREE.Vector3(...o)); }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color: farbe, transparent: true, opacity: deckkraft, depthWrite: false, blending: THREE.AdditiveBlending }));
}
function punkt(farbe, groesse) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: punktTex, color: farbe, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.userData.gr = groesse; return s;
}

let sb = null, sAzi = 0.6, sEle = 0.55, sAbstand = 0.08, sAbstandZiel = 3, sZiel = new THREE.Vector3(), sZielZiel = new THREE.Vector3(), sFrei = false, sStart = 0;
const schilder = $('schilder');
function schild(text, klasse) { const d = document.createElement('div'); d.className = 'schild ' + (klasse || ''); d.textContent = text; schilder.append(d); d._w = d.offsetWidth; return d; } // Breite jetzt messen (später evtl. ausgeblendet)

function baueSonnensystem(m) {
  // alte Bahnen freigeben (sonst wächst der Grafikspeicher bei jedem Öffnen); gemeinsame Texturen bleiben
  sonnGruppe.traverse(o => { if (o !== sonnGruppe) { o.geometry?.dispose(); o.material?.dispose(); } });
  sonnGruppe.clear(); schilder.replaceChildren();
  const z = m.roh, I = m.I, g = n => z[I[n]];
  const t = m.t;
  const bahn = { a: g('a'), e: g('e'), i: g('i'), peri: g('peri'), node: g('node'), q: g('q') };
  const erde = B.erdeOrt(t);
  const gueltig = [bahn.e, bahn.i, bahn.peri, bahn.node, bahn.q].every(Number.isFinite);
  const offen = !(bahn.e < 1) || !(bahn.a > 0);
  const objs = { schilder: [] };

  // Planeten
  for (const p of B.PLANETEN) {
    const ist = p.name === 'Erde';
    sonnGruppe.add(bahnLinie(B.planetBahn(p, t), ist ? 0x6fa8ff : 0xb8c4e0, ist ? 0.55 : 0.2, -180, 180, 256));
    const o = new THREE.Vector3(...(ist ? erde : B.planetOrt(p, t)));
    const s = punkt(ist ? 0x7fb4ff : 0xe8ecf6, ist ? 0.022 : 0.014); s.position.copy(o); sonnGruppe.add(s);
    objs.schilder.push({ el: schild(p.name, ist ? 'gross' : ''), pos: o, min: p.a });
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
  const spurN = 90, spurPos = new Float32Array(spurN * 3), spurFarbe = new Float32Array(spurN * 3);
  const spurG = new THREE.BufferGeometry(); spurG.setAttribute('position', new THREE.BufferAttribute(spurPos, 3)); spurG.setAttribute('color', new THREE.BufferAttribute(spurFarbe, 3));
  const spur = new THREE.Line(spurG, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  spur.frustumCulled = false; sonnGruppe.add(spur);
  const staubSchild = schild('Staubkorn', 'staub');

  // Mutterkörper
  const k = KOMET[m.code];
  let kometQ = 0;
  if (k && [k.e, k.i, k.peri, k.node, k.q].every(Number.isFinite)) {
    sonnGruppe.add(bahnLinie(k, 0x8ff0d8, 0.42, -179.5, 179.5, 1024));
    kometQ = k.a ? k.a * (1 + k.e) : 0;
    const ort = B.koerperOrt(k, t);
    if (ort) {
      const ks = new THREE.Sprite(new THREE.SpriteMaterial({ map: kometTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff }));
      ks.center.set(0.5, 1 - 36 / 256); ks.position.set(...ort); ks.userData.komet = true; sonnGruppe.add(ks); objs.komet = ks;
      objs.schilder.push({ el: schild(`${k.name} · Ort an diesem Tag`, 'komet'), pos: ks.position, min: 0, versatz: 18 });
    }
  }
  const M0 = !offen && gueltig ? B.mAusNu(bahn.e, nuT) : 0;
  const R1 = Math.max(1.8, Math.min(Q * 1.15, 7));
  const R2 = Math.max(R1, Math.min(Math.max(Q, kometQ) * 1.1, 140));
  sb = { m, bahn, offen, gueltig, nuT, M0, staub, spurPos, spurFarbe, spurG, spurN, spurFill: 0, staubSchild, objs, R1, R2, erde: new THREE.Vector3(...erde), Q,
    T: offen ? 7 : 8 + 3 * Math.log10(Math.max(1, bahn.a)) };
  sAbstand = 0.06; sAbstandZiel = R1 * 2.1; sZiel.copy(sb.erde); sZielZiel.set(0, 0, 0); sFrei = false; sStart = performance.now();
  sAzi = Math.atan2(-sb.erde.z, sb.erde.x) + 0.9; sEle = 0.62;
}

function staubOrt(s) {
  const { bahn } = s;
  if (!s.gueltig) return s.erde;
  if (!s.offen) return new THREE.Vector3(...B.ortBeiNu(bahn, B.nuAusM(bahn.e, s.M0 - 360 * s.lauf / s.T)));
  // offen: rückwärts entlang der Bahn bis 8 AE, dann stehen bleiben — gleichmäßig in der (hyperbolischen) mittleren
  // Anomalie, also mit Keplers Tempo-Verhältnis: nahe der Sonne schnell, draußen langsam
  const nuMax = Math.acos(Math.max(-1, Math.min(1, (bahn.q * (1 + bahn.e) / 8 - 1) / bahn.e))) / Math.PI * 180;
  const m0 = B.mOffenAusNu(bahn.e, s.nuT), m1 = B.mOffenAusNu(bahn.e, -nuMax);
  const nu = B.nuOffenAusM(bahn.e, m0 + (m1 - m0) * Math.min(1, s.lauf / s.T));
  return new THREE.Vector3(...B.ortBeiNu(bahn, Math.max(-nuMax, nu)));
}

function sonnBild(dt) {
  if (!sb) return;
  const verg = (performance.now() - sStart) / 1000;
  sb.lauf = Math.max(0, verg - 1.6) * (leise ? 0 : 1);
  // Kamera: erst an der Erde, dann hinaus; nach ~7 s ggf. weiter, damit die Kometenbahn ganz ins Bild passt
  if (!sFrei) { sAbstandZiel = (verg > 7 ? sb.R2 : sb.R1) * 2.1 * Math.max(1, 0.75 / kamS.aspect); sAzi += dt * 0.025; }
  const fz = 1 - Math.exp(-dt * (verg < 3 ? 1.1 : 0.7));
  sAbstand += (sAbstandZiel - sAbstand) * fz;
  sZiel.lerp(sZielZiel, 1 - Math.exp(-dt * 0.9));
  kamS.position.set(Math.cos(sAzi) * Math.cos(sEle), Math.sin(sEle), -Math.sin(sAzi) * Math.cos(sEle)).multiplyScalar(sAbstand).add(sZiel);
  kamS.lookAt(sZiel);
  kamS.near = Math.max(0.0005, sAbstand * 0.01); kamS.far = Math.max(50, sAbstand * 40); kamS.updateProjectionMatrix();
  // Größen in Bildschirm-Anteilen halten
  const perPx = d => d * Math.tan(kamS.fov * Math.PI / 360) * 2 / innerHeight;
  sonnGruppe.traverse(o => { if (o.isSprite && o.userData.gr) o.scale.setScalar(Math.max(o.userData.gr * Math.min(sAbstand, 3) * 0.6, perPx(o.position.distanceTo(kamS.position)) * (o.userData.gr > 0.02 ? 16 : 11))); });
  sonneSp.scale.setScalar(Math.max(0.25, perPx(sAbstand) * 120));
  // Staubkorn + Spur
  const p = staubOrt(sb); sb.staub.position.copy(p);
  sb.staub.material.opacity = 0.6 + 0.4 * Math.sin(verg * 5);
  const sp = sb.spurPos; sp.copyWithin(3, 0, (sb.spurN - 1) * 3); sp[0] = p.x; sp[1] = p.y; sp[2] = p.z;
  if (sb.spurFill < sb.spurN) { for (let k = sb.spurFill; k < sb.spurN; k++) { sp[k * 3] = p.x; sp[k * 3 + 1] = p.y; sp[k * 3 + 2] = p.z; } sb.spurFill = sb.spurN; }
  for (let k = 0; k < sb.spurN; k++) { const a = (1 - k / sb.spurN) ** 1.6; sb.spurFarbe.set([1.0 * a, 0.82 * a, 0.55 * a], k * 3); }
  sb.spurG.attributes.position.needsUpdate = true; sb.spurG.attributes.color.needsUpdate = true;
  // Komet: Schweif zeigt von der Sonne weg
  const ko = sb.objs.komet;
  if (ko) {
    const a = bildschirm(ko.position, kamS), s0 = bildschirm(new THREE.Vector3(), kamS);
    ko.material.rotation = Math.atan2(-(a.y - s0.y), a.x - s0.x) + Math.PI / 2 + Math.PI;
    const px = perPx(ko.position.distanceTo(kamS.position)); ko.scale.set(px * 26, px * 104, 1);
  }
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
  setze(sb.staubSchild, p, -16, verg > 1.2);
  const rang = o => o.el.classList.contains('komet') ? 0 : o.el.textContent === 'Erde' ? 1 : o.unten ? 2 : 3;
  for (const o of [...sb.objs.schilder].sort((a, b) => rang(a) - rang(b)))
    setze(o.el, o.pos, o.unten ? -22 : (o.versatz || 14), o.min === 0 || (o.min > R * 0.05 && o.min < R * 2.5));
}

// ---------- Bahnkarte ----------
let wahlK = -1, wechselt = false, spielteVorher = true;
// Während der 450-ms-Blende wird kein zweiter Wechsel angenommen (Doppelklick, Escape mitten im Übergang)
function oeffneBahn(k) {
  if (wechselt || ansicht !== 'erde') return;
  wechselt = true; spielteVorher = spielt;
  const m = M[k]; wahlK = k; uni.uWahl.value = k;
  setzeSpiel(false); $('tipp').classList.add('weg');
  $('blende').classList.add('an');
  setTimeout(() => {
    baueSonnensystem(m); fuelleKarte(m);
    ansicht = 'sonne'; document.body.dataset.ansicht = 'sonne';
    for (const id of ['kopf', 'fuss', 'tipp']) $(id).style.visibility = 'hidden';
    document.querySelector('.leiste').style.visibility = 'hidden';
    $('blende').classList.remove('an'); $('karte').classList.add('da'); $('karte').inert = false;
    $('zurueck').focus({ preventScroll: true });
    wechselt = false;
  }, leise ? 0 : 450);
}
function zurErde() {
  if (wechselt || ansicht !== 'sonne') return;
  wechselt = true;
  $('karte').classList.remove('da'); $('karte').inert = true; $('blende').classList.add('an');
  setTimeout(() => {
    ansicht = 'erde'; document.body.dataset.ansicht = 'erde'; schilder.replaceChildren(); sb = null;
    for (const id of ['kopf', 'fuss']) $(id).style.visibility = '';
    document.querySelector('.leiste').style.visibility = '';
    uni.uWahl.value = -1; wahlK = -1;
    $('blende').classList.remove('an'); setzeSpiel(spielteVorher); // wer vorher angehalten hatte, findet es wieder angehalten vor
    wechselt = false;
  }, leise ? 0 : 450);
}
$('zurueck').addEventListener('click', zurErde);
addEventListener('keydown', e => {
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
    '. Bahnen und Abstände maßstäblich, die Punkte viel zu groß. Der Lichtpunkt läuft mit Keplers Tempo: nahe der Sonne schnell, draußen langsam.';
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
  if (ansicht === 'erde') {
    if (spielt && !scrubbt) { uT += dt; if (uT > LOOP + 3) uT = 0; }
    uni.uT.value = uT; uni.uZoom.value = zoom;
    const tD = t0 + Math.min(LOOP, uT) / LOOP * (t1 - t0);
    const sp = B.sonnenpunkt(tD); sonne.set(...B.vektor(sp.lat, sp.lon));
    if ((folge += dt) > 0.4) { folge = 0; if (jetztMs > freiBis) folgen(); }
    if (jetztMs > freiBis && !leise) blick.lerp(folgeZiel, 1 - Math.exp(-dt * 0.12)).normalize();
    zoom += (zoomZiel - zoom) * (1 - Math.exp(-dt * 6));
    kamE.position.copy(blick).multiplyScalar(1 + (ABSTAND - 1) / zoom);
    kamE.lookAt(0, 0, 0);
    kamE.near = Math.max(0.01, (1 + (ABSTAND - 1) / zoom - 1) * 0.3); kamE.updateProjectionMatrix();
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
    $('stand').textContent = `Stand der Daten: ${zeitDe(t1)} Uhr${daten.ersatz ? ' (Ersatzstand)' : ''}`;
    groesse(); setzeSpiel(spielt);
    // Start dort, wo am meisten los ist
    { const c = dichteste(M.filter(m => m.aT < 12).map(m => m.E)) || dichteste(M.map(m => m.E)); if (c) { blick.copy(c); folgeZiel.copy(c); } }
    // gleich dorthin, wo zur Startzeit Schnuppen fallen
    folgen(); blick.copy(folgeZiel);
    $('laden').classList.add('weg');
    setTimeout(() => $('tipp').classList.add('weg'), 25000);
    requestAnimationFrame(bild);
    window.__stern = { M, uni, renderer, erdSzene, oeffneBahn, zurErde, setzeUT: v => { uT = v; }, setzeSpiel, waehleStrom, zoom: z => { zoomZiel = zoom = z; }, blick: (la, lo) => { blick.set(...B.vektor(la, lo)); freiBis = performance.now() + 1e9; } };
  } catch (err) {
    $('laden').innerHTML = '';
    $('laden').append(Object.assign(document.createElement('span'), { className: 'fehler', textContent: 'Die Sternschnuppen konnten gerade nicht geladen werden. Bitte später noch einmal versuchen.' }));
    console.error(err);
  }
})();
