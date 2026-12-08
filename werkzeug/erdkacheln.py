"""Scharfe Erdkarten (≈1 km je Bildpunkt) für die Gegenden, über denen Sternschnuppen fallen.
Quelle: NASA GIBS (gemeinfrei): Blue Marble Next Generation (Tag) + VIIRS Black Marble 2016 (Nachtlichter).
Je Zelle (9°×9°, siehe zellen.py) 2×2 GIBS-Kacheln der Stufe 6 (je 4,5°, 512 px) → 1024×1024 WebP.
Aufruf: python werkzeug/erdkacheln.py [max_zellen]   (bereits vorhandene Dateien werden übersprungen)
Schreibt site/textures/detail/t_<spalte>_<zeile>.webp, n_<…>.webp und index.json (Liste der Zellen)."""
import io, json, os, sys, time, urllib.request
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HIER = os.path.dirname(os.path.abspath(__file__))
ZIEL = os.path.join(HIER, "..", "site", "textures", "detail")
os.makedirs(ZIEL, exist_ok=True)
URL = {
    "t": "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_NextGeneration/default/500m/6/{r}/{c}.jpeg",
    "n": "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/6/{r}/{c}.png",
}
QUALI = {"t": 80, "n": 78}


def hole(url):
    for versuch in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "sternenstaub-kartenbau"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return Image.open(io.BytesIO(r.read())).convert("RGB")
        except Exception as e:  # Netz wackelt: kurz warten, nochmal
            letzter = e
            time.sleep(2 + 3 * versuch)
    raise RuntimeError(f"{url}: {letzter}")


def main():
    zellen = json.load(open(os.path.join(HIER, "zellen.json"), encoding="utf-8"))
    grenze = int(sys.argv[1]) if len(sys.argv) > 1 else len(zellen)
    fertig, neu, bytes_ = [], 0, 0
    for k, (c, r) in enumerate(zellen[:grenze]):
        for art in ("t", "n"):
            pfad = os.path.join(ZIEL, f"{art}_{c}_{r}.webp")
            if not os.path.exists(pfad):
                bild = Image.new("RGB", (1024, 1024))
                for i in (0, 1):
                    for j in (0, 1):
                        bild.paste(hole(URL[art].format(r=2 * r + j, c=2 * c + i)), (512 * i, 512 * j))
                        time.sleep(0.15)  # freundlich zum NASA-Server
                tmp = pfad + ".neu"
                bild.save(tmp, "WEBP", quality=QUALI[art], method=6)
                os.replace(tmp, pfad)
                neu += 1
            bytes_ += os.path.getsize(pfad)
        fertig.append([c, r])
        if k % 10 == 0:
            print(f"{k + 1}/{grenze} Zellen, {bytes_ / 1e6:.1f} MB", flush=True)
    with open(os.path.join(ZIEL, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"zelle": 9, "px": 1024, "quelle": "NASA GIBS: Blue Marble Next Generation, VIIRS Black Marble 2016",
                   "zellen": fertig}, f)
    print(f"fertig: {len(fertig)} Zellen, {neu} Bilder neu, zusammen {bytes_ / 1e6:.1f} MB")


main()
