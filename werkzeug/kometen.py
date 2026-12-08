# Holt die Bahnelemente der Mutterkörper (nur sichere Zuordnungen) von der JPL Small-Body Database
# und schreibt site/data/kometen.json. Einmal beim Bau laufen lassen, nicht je Besucher.
import json, sys, os, urllib.request, urllib.parse
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ZUORDNUNG = {  # IAU-Code -> (SBDB-Suchname, Anzeigename, Art, Schauer-Name deutsch)
    "GEM": ("3200", "(3200) Phaethon", "Asteroid", "Geminiden"),
    "PER": ("109P", "109P/Swift-Tuttle", "Komet", "Perseiden"),
    "LEO": ("55P", "55P/Tempel-Tuttle", "Komet", "Leoniden"),
    "ORI": ("1P", "1P/Halley", "Komet", "Orioniden"),
    "ETA": ("1P", "1P/Halley", "Komet", "Eta-Aquariiden"),
    "URS": ("8P", "8P/Tuttle", "Komet", "Ursiden"),
    "QUA": ("2003 EH1", "2003 EH1", "Asteroid", "Quadrantiden"),
    "LYR": ("C/1861 G1", "C/1861 G1 (Thatcher)", "Komet", "Lyriden"),
    "DRA": ("21P", "21P/Giacobini-Zinner", "Komet", "Draconiden"),
    "STA": ("2P", "2P/Encke", "Komet", "Südliche Tauriden"),
    "NTA": ("2P", "2P/Encke", "Komet", "Nördliche Tauriden"),
    "MON": ("C/1917 F1", "C/1917 F1 (Mellish)", "Komet", "Monocerotiden (Dez.)"),
}

def hole(sstr):
    url = "https://ssd-api.jpl.nasa.gov/sbdb.api?" + urllib.parse.urlencode({"sstr": sstr, "full-prec": "1"})  # ohne full-prec rundet die API stark (Phaethon e=0.89, Ω=265.0 statt 265.10)
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "sternenstaub-bau"}), timeout=40) as r:
        j = json.load(r)
    el = {e["name"]: e["value"] for e in j["orbit"]["elements"]}
    f = lambda k: float(el[k]) if el.get(k) not in (None, "") else None
    return {"a": f("a"), "e": f("e"), "i": f("i"), "peri": f("w"), "node": f("om"), "q": f("q"), "tp": f("tp"),
            "epoche": j["orbit"].get("epoch"), "voll": j["object"].get("fullname")}

def horizons_tp(cmd, jd):
    """Perihelzeit (JD) der Bahn, die JPL Horizons zum Zeitpunkt jd berechnet (mit Störungen durch die Planeten)."""
    import re
    q = {"format": "json", "COMMAND": f"'{cmd}'", "OBJ_DATA": "NO", "MAKE_EPHEM": "YES", "EPHEM_TYPE": "ELEMENTS",
         "CENTER": "'500@10'", "START_TIME": f"'JD{jd:.1f}'", "STOP_TIME": f"'JD{jd + 1:.1f}'", "STEP_SIZE": "'1 d'"}
    url = "https://ssd.jpl.nasa.gov/api/horizons.api?" + urllib.parse.urlencode(q)
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "sternenstaub-bau"}), timeout=60) as r:
        m = re.search(r"Tp=\s*([\d.]+)", json.load(r)["result"])
    return float(m.group(1)) if m else None

def naechste_perihelien(s, art, b, ab_jd, anzahl=3):
    """Die nächsten Sonnennähen nach ab_jd, je aus Horizons (die ungestörte Kepler-Rechnung lag bei Halley ein
    halbes Jahr daneben: Januar 2062 statt 28.07.2061). Kepler dient nur als Startwert. Umlauf > 200 Jahre: keine."""
    if not b["a"] or not b["tp"] or b["a"] ** 1.5 > 200:
        return []
    P = 365.25 * b["a"] ** 1.5
    liste, d = [], ab_jd
    for _ in range(anzahl):
        start = b["tp"] + -(-(d - b["tp"]) // P) * P
        jahr = int((start - 2451545) / 365.25 + 2000) + 1
        cmd = f"DES={s};CAP<{jahr};NOFRAG" if art == "Komet" else (f"{s};" if s.isdigit() else f"DES={s};")  # nummerierter Asteroid: „DES=3200;“ findet Horizons nicht
        tp = start
        for _ in range(2):  # zweimal: Horizons-Elemente am vorläufigen Termin, dann am verbesserten
            neu_tp = horizons_tp(cmd, tp)
            if neu_tp is None:
                return liste
            tp = neu_tp
        liste.append(round(tp, 4))
        print(f"   {s}: Sonnennähe JD {tp:.2f} (Kepler-Start {start:.2f}, Abweichung {tp - start:+.1f} Tage)")
        d = max(tp, start) + 30  # nur tp+30 ließ den Kepler-Startwert stehen, wenn er hinter tp lag → dreimal derselbe Termin
        if liste[-1:] and len(liste) > 1 and abs(liste[-1] - liste[-2]) < P / 2:
            liste.pop()  # Sicherung: nie zweimal dieselbe Sonnennähe
        if tp > ab_jd + 40 * 365.25:
            break
    return liste

import time
HEUTE_JD = time.time() / 86400 + 2440587.5
aus, cache = {}, {}
for code, (s, name, art, schauer) in ZUORDNUNG.items():
    if s not in cache:
        cache[s] = hole(s)
        cache[s]["tpNaechste"] = naechste_perihelien(s, art, cache[s], HEUTE_JD - 400)
    b = cache[s]
    aus[code] = {"name": name, "art": art, "schauer": schauer, **b}
    print(code, name, b["a"], b["e"], b["i"], b["voll"])

ziel = os.path.join(os.path.dirname(__file__), "..", "site", "data", "kometen.json")
os.makedirs(os.path.dirname(ziel), exist_ok=True)
tmp = ziel + ".neu"
with open(tmp, "w", encoding="utf-8") as fh:
    json.dump({"quelle": "JPL Small-Body Database (ssd-api.jpl.nasa.gov); tpNaechste: JPL Horizons", "koerper": aus}, fh, ensure_ascii=False, indent=1)
os.replace(tmp, ziel)
print("geschrieben:", len(aus))
