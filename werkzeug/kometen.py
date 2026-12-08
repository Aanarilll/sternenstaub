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

aus, cache = {}, {}
for code, (s, name, art, schauer) in ZUORDNUNG.items():
    if s not in cache:
        cache[s] = hole(s)
    b = cache[s]
    aus[code] = {"name": name, "art": art, "schauer": schauer, **b}
    print(code, name, b["a"], b["e"], b["i"], b["voll"])

ziel = os.path.join(os.path.dirname(__file__), "..", "site", "data", "kometen.json")
os.makedirs(os.path.dirname(ziel), exist_ok=True)
tmp = ziel + ".neu"
with open(tmp, "w", encoding="utf-8") as fh:
    json.dump({"quelle": "JPL Small-Body Database (ssd-api.jpl.nasa.gov)", "koerper": aus}, fh, ensure_ascii=False, indent=1)
os.replace(tmp, ziel)
print("geschrieben:", len(aus))
