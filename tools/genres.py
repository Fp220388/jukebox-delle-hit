"""Scarica i generi da Wikipedia (infobox del brano, poi dell'artista) in blocchi da 50 titoli."""
import json, re, sys, time, urllib.request, urllib.parse

UA = "jukebox-chart-import/1.0 (personal non-commercial script)"
charts = json.load(open(sys.argv[1]))
out_path = sys.argv[2]
try:
    cache = json.load(open(out_path))
except Exception:
    cache = {}

def fetch(lang, titles):
    q = urllib.parse.urlencode({
        "action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
        "rvsection": 0, "redirects": 1, "format": "json", "formatversion": 2,
        "titles": "|".join(titles)})
    req = urllib.request.Request(f"https://{lang}.wikipedia.org/w/api.php?{q}", headers={"User-Agent": UA})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except Exception as e:
            print("retry", e, file=sys.stderr); time.sleep(5 * (attempt + 1))
    return {}

def genre_field(wt, lang):
    if not wt: return None
    key = r"genre" if lang == "en" else r"genere"
    m = re.search(r"\|\s*" + key + r"\s*=(.*?)(?=\n\s*\||\n\}\})", wt, flags=re.S | re.I)
    if not m: return None
    g = m.group(1)
    g = re.sub(r"<!--.*?-->|<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", g, flags=re.S)
    g = re.sub(r"\[\[([^\]|]*)\|([^\]]*)\]\]", r"\2", g)
    g = re.sub(r"\[\[([^\]]*)\]\]", r"\1", g)
    g = re.sub(r"\{\{\s*(?:hlist|flatlist|ubl|unbulleted list|plainlist)\s*\|?", "", g, flags=re.I)
    g = re.sub(r"[{}*]", " ", g)
    g = re.sub(r"\s+", " ", g).strip(" |,")
    return g or None

def run(lang, titles):
    titles = [t for t in dict.fromkeys(titles) if t and f"{lang}:{t}" not in cache]
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        data = fetch(lang, chunk)
        q = data.get("query", {})
        back = {}
        for n in q.get("normalized", []): back[n["to"]] = n["from"]
        for r in q.get("redirects", []): back[r["to"]] = back.get(r["from"], r["from"])
        for p in q.get("pages", []):
            src = back.get(p["title"], p["title"])
            wt = (p.get("revisions") or [{}])[0].get("slots", {}).get("main", {}).get("content")
            cache[f"{lang}:{src}"] = genre_field(wt, lang)
        for t in chunk: cache.setdefault(f"{lang}:{t}", None)
        json.dump(cache, open(out_path, "w"), ensure_ascii=False, indent=0)
        time.sleep(1.5)
        print(lang, i + len(chunk), "/", len(titles), file=sys.stderr)

def main_artist(a):
    return re.split(r"\s+(?:featuring|feat\.?|ft\.?|with|and|&|x|e|vs\.?|con)\s+|\s*,\s*|\s*/\s*", a, flags=re.I)[0].strip()

# 1) articoli dei brani Billboard (link nella tabella)
run("en", [x["link"] for y in charts.values() for x in y["usa"] if x.get("link")])
# 2) artisti principali: en per tutti, it per la classifica italiana
run("en", [main_artist(x["artista"]) for y in charts.values() for c in y.values() for x in c])
run("it", [main_artist(x["artista"]) for y in charts.values() for x in y["italia"]])
print("fatto", len(cache))
