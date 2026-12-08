// Schreibt die Sternschnuppen-Datei mit DEM Leser functions/_lib/gmn.js (eine Quelle für alles).
// Ohne Angabe: site/data/schnuppen.json (Notfall-Kopie, die mit der Seite ausgeliefert wird; vor jedem Deploy laufen lassen).
// Mit Angabe (GitHub Action): node werkzeug/notfall.mjs aus/schnuppen.json
// 0 Schnuppen = Abbruch mit Fehlercode, die alte Datei bleibt (leerer Lauf ersetzt nie den guten Stand).
import { schnuppen } from '../functions/_lib/gmn.js';
import { writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ziel = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../site/data/schnuppen.json', import.meta.url));
const t0 = performance.now();
const d = await schnuppen();
const t1 = performance.now();
if (!d.z.length) { console.error('0 Schnuppen — Datei bleibt unverändert'); process.exit(1); }
mkdirSync(dirname(ziel), { recursive: true });
const text = JSON.stringify(d);
writeFileSync(ziel + '.neu', text); renameSync(ziel + '.neu', ziel);
const codes = {}; for (const z of d.z) codes[z[1] || 'spor'] = (codes[z[1] || 'spor'] || 0) + 1;
console.log(`${d.z.length} Schnuppen ${d.datenAb} … ${d.datenBis}, ${(text.length / 1024).toFixed(0)} KB, ${(t1 - t0).toFixed(0)} ms gesamt → ${ziel}`);
console.log(Object.entries(codes).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x.join(':')).join('  '));
