"""Unisce le classifiche USA e Italia, assegna i generi e scrive data/charts-demo.json."""
import json, re, sys, unicodedata

charts = json.load(open(sys.argv[1]))
gcache = json.load(open(sys.argv[2]))
proto = json.load(open(sys.argv[3]))  # vecchio file: per riusare BPM e tonalità noti
OUT = sys.argv[4]
TOP = 20

def norm(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    s = re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", s)
    s = s.replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()

def main_artist(a):
    return re.split(r"\s+(?:featuring|feat\.?|ft\.?|with|and|&|x|e|vs\.?|con)\s+|\s*,\s*|\s*/\s*", a, flags=re.I)[0].strip()

def clean_title(t):
    t = re.sub(r"\s*\[[^\]]*\]", "", t).strip()
    return t[:1].upper() + t[1:] if t else t

BUCKETS = [
    ("latin", ["latin", "reggaeton", "salsa", "bachata", "cumbia", "merengue", "dembow", "musica latina", "lambada"]),
    ("hiphop", ["hip hop", "hip-hop", "rap", "trap", "r&b", "rhythm and blues", "contemporary r", "soul", "funk",
                "new jack swing", "drill", "crunk", "urban"]),
    ("dance", ["dance", "house", "disco", "techno", "trance", "electro", "edm", "eurodance", "italo", "hi-nrg",
               "elettronica", "new beat", "eurobeat", "dubstep"]),
    ("country", ["country", "bluegrass", "americana"]),
    ("rock", ["rock", "metal", "grunge", "punk", "new wave", "alternative", "indie", "glam", "post-punk"]),
    ("pop", ["pop", "ballad", "ballata", "cantautor", "musica d'autore", "melodic", "adult contemporary", "soft"]),
]

def bucket(g):
    if not g: return None
    g = g.lower()
    g = re.split(r"<ref|cite |\bref\b", g)[0]
    best = None
    for name, kws in BUCKETS:
        for k in kws:
            m = re.search(r"(?<![a-z])" + re.escape(k), g)
            if m and (best is None or m.start() < best[0]):
                best = (m.start(), name)
    return best[1] if best else None

def genre_for(entry, chart):
    tries = []
    if entry.get("link"): tries.append(f"en:{entry['link']}")
    a = main_artist(entry["artista"])
    if chart == "italia": tries += [f"it:{a}", f"en:{a}"]
    else: tries += [f"en:{a}", f"it:{a}"]
    for k in tries:
        b = bucket(gcache.get(k))
        if b: return b, k
    return "pop", None

old = {(norm(b["titolo"]), norm(main_artist(b["artista"]))): b for b in proto["brani"]}

songs = {}  # (anno, titolo, artista) normalizzati -> voce
stats = {"genere_da_brano": 0, "genere_da_artista": 0, "genere_predefinito": 0}
for y in range(1980, 2025):
    for chart in ("usa", "italia"):
        for e in charts[str(y)][chart][:TOP]:
            key = (y, norm(e["titolo"]), norm(main_artist(e["artista"])))
            s = songs.get(key)
            if not s:
                g, src = genre_for(e, chart)
                stats["genere_predefinito" if not src else "genere_da_brano" if "(" in src or (e.get("link") and src == f"en:{e['link']}") else "genere_da_artista"] += 1
                p = old.get(key[1:])
                s = songs[key] = {
                    "titolo": clean_title(e["titolo"]), "artista": e["artista"], "anno": y,
                    "bpm": p["bpm"] if p else None, "tonalita": p["tonalita"] if p else None,
                    "genere": g, "punteggi": {}, "posizioni": {},
                }
            s["posizioni"][chart] = e["rank"]
            s["punteggi"][chart] = TOP + 1 - e["rank"]

# Globale: media dei punteggi USA e Italia (0 dove il brano manca), poi posizione nell'anno
by_year = {}
for s in songs.values():
    for c in ("usa", "italia"):
        s["punteggi"].setdefault(c, 0)
    s["punteggi"]["globale"] = round((s["punteggi"]["usa"] + s["punteggi"]["italia"]) / 2, 1)
    by_year.setdefault(s["anno"], []).append(s)
brani = []
for y in sorted(by_year):
    lst = sorted(by_year[y], key=lambda s: (-s["punteggi"]["globale"], s["posizioni"].get("usa", 99) + s["posizioni"].get("italia", 99)))
    for i, s in enumerate(lst, 1):
        s["posizioni"]["globale"] = i
        s["punteggi"]["globale"] = len(lst) + 1 - i  # ordine globale senza pareggi
        s["punteggi"] = {k: s["punteggi"][k] for k in ("globale", "usa", "italia")}
        s["posizioni"] = {k: s["posizioni"][k] for k in ("globale", "usa", "italia") if k in s["posizioni"]}
        brani.append(s)

out = {
    "nota": ("Classifiche di fine anno 1980-2024, primi 20 brani per anno. Stati Uniti: Billboard Year-End Hot 100 "
             "(da Wikipedia). Italia: Top annuali singoli di Hit Parade Italia (hitparadeitalia.it). Globale: media "
             "dei punteggi delle due classifiche. Generi ricavati da Wikipedia (brano o artista) e raggruppati; "
             "BPM e tonalità noti solo per alcuni brani."),
    "fonti": [
        "https://en.wikipedia.org/wiki/Billboard_Year-End_Hot_100_singles_of_1995",
        "https://www.hitparadeitalia.it/hp_yends/hpe1995.htm",
    ],
    "classifiche": [{"id": "globale", "nome": "Globale"}, {"id": "usa", "nome": "Stati Uniti"}, {"id": "italia", "nome": "Italia"}],
    "generi": {"pop": "Pop", "rock": "Rock", "dance": "Dance", "hiphop": "Hip-hop / R&B", "latin": "Latin", "country": "Country"},
    "brani": brani,
}
txt = json.dumps(out, ensure_ascii=False, indent=1)
txt = re.sub(r'\{\n\s+"titolo"[\s\S]*?\n  \}', lambda m: re.sub(r"\n\s*", "", m.group(0)), txt)
open(OUT, "w").write(txt + "\n")
from collections import Counter
print(len(brani), "brani;", stats, Counter(b["genere"] for b in brani), "con bpm:", sum(1 for b in brani if b["bpm"]))
