"""Welche 9°-Zellen brauchen scharfe Erdkarten? Aus einer GMN-Monatsdatei alle Endpunkte zählen.
Aufruf: python werkzeug/zellen.py <traj_summary_monthly_JJJJMM.txt> [weitere ...]
Schreibt werkzeug/zellen.json: Liste [spalte, zeile] (Zelle = 9°×9°, Ursprung 180° W / 90° N, wie NASA GIBS).
Jede Zelle mit mindestens 1 Endpunkt + ihr Nachbarring (die Seite lädt 3×3 Zellen um die gewählte Schnuppe)."""
import json, sys, os

ZELLE = 9.0
treffer = {}
for pfad in sys.argv[1:]:
    with open(pfad, encoding="utf-8", errors="replace") as f:
        kopf = []
        for zeile in f:
            zeile = zeile.lstrip("\r")  # GMN trennt Zeilen mit "\n\r"
            if not zeile.strip():
                continue
            if zeile.startswith("#"):
                kopf.append(zeile)
                continue
            if not kopf:
                continue
            if "h1" not in dir():
                h1 = [s.strip() for s in kopf[1][1:].split(";")]
                la, lo = h1.index("LatEnd"), h1.index("LonEnd")
            t = zeile.split(";")
            try:
                lat, lon = float(t[la]), float(t[lo])
            except (ValueError, IndexError):
                continue
            c = (int((lon + 180) // ZELLE) % 40, min(19, int((90 - lat) // ZELLE)))
            treffer[c] = treffer.get(c, 0) + 1

ring = set()
for (a, b) in treffer:
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            if 0 <= b + j < 20:
                ring.add(((a + i) % 40, b + j))
aus = sorted(ring)
ziel = os.path.join(os.path.dirname(__file__), "zellen.json")
with open(ziel, "w", encoding="utf-8") as f:
    json.dump(aus, f)
print(f"Endpunkte in {len(treffer)} Zellen, mit Ring {len(aus)} Zellen -> {ziel}")
