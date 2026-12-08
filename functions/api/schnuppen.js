// Cloudflare Pages Function: /api/schnuppen
// Rechnet NICHTS selbst (Cloudflare Free erlaubt nur 10 ms Rechenzeit, das Lesen der GMN-Datei braucht ~30 ms).
// Die fertige Datei erzeugt stündlich eine GitHub Action (.github/workflows/daten.yml) mit demselben Leser
// (functions/_lib/gmn.js) und legt sie im Zweig "daten" ab. Hier wird sie nur durchgereicht — die Besucher-IP
// geht weder an GMN noch an GitHub. Fällt GitHub aus: letzter guter Stand aus dem Zwischenspeicher (3 Tage),
// sonst antwortet die Seite mit der mitgelieferten Notfall-Kopie (data/schnuppen.json).

const QUELLE = 'https://raw.githubusercontent.com/Aanarilll/sternenstaub/daten/schnuppen.json';
const DAUER = 10 * 60;

export async function onRequestGet({ request, waitUntil }) {
  const cache = caches.default;
  const k = n => new Request(new URL(`/api/schnuppen?${n}`, request.url).toString());
  const fertig = await cache.match(k('v=2'));
  if (fertig) return fertig;

  let text = null, ttl = DAUER, ersatz = false;
  try {
    const r = await fetch(QUELLE, { cf: { cacheTtl: 300 } });
    if (r.ok) {
      text = await r.text();
      // nur ein billiger Plausibilitätstest, kein JSON.parse über 300 KB
      if (!text.startsWith('{"quelle"') || text.length < 1000) text = null;
    }
  } catch (_) { text = null; }

  if (text) {
    waitUntil(cache.put(k('gut=2'), new Response(text, { headers: { 'Cache-Control': 'public, max-age=259200' } })));
  } else {
    const gut = await cache.match(k('gut=2'));
    if (gut) { text = await gut.text(); ersatz = true; }
    ttl = 300;
  }
  if (!text) return new Response(JSON.stringify({ fehler: 'keine Daten' }), { status: 503, headers: { 'Content-Type': 'application/json' } });

  const antwort = new Response(text, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${ttl}`, ...(ersatz ? { 'X-Ersatzstand': '1' } : {}) },
  });
  waitUntil(cache.put(k('v=2'), antwort.clone()));
  return antwort;
}
