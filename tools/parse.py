import re, json, html, sys, os
RAW = sys.argv[1]
TOP = 20

def clean_wiki(s):
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref[^>]*/>", "", s)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"\{\{(?:sort|sortname)\|[^|}]*\|([^}]*)\}\}", r"\1", s, flags=re.I)
    s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"\[\[([^\]|]*)\|([^\]]*)\]\]", r"\2", s)
    s = re.sub(r"\[\[([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("''", "")
    return html.unescape(re.sub(r"\s+", " ", s)).strip()

def first_link(s):
    m = re.search(r"\[\[([^\]|#]*)", s)
    return m.group(1).strip() if m else None

def parse_bb(y):
    txt = open(f"{RAW}/bb{y}.txt", encoding="utf8").read()
    i = txt.find('{| class="wikitable')
    j = txt.find("\n|}", i)
    body = txt[i:j]
    rows = body.split("\n|-")[1:]
    span = {}  # col -> [remaining, value]
    out = []
    for r in rows:
        lines = [l for l in r.strip().split("\n") if l.strip()]
        if not lines or lines[0].startswith("!") and "scope=\"col\"" in lines[0]:
            continue
        cells = []
        for l in lines:
            l = l.lstrip("|!").strip()
            cells += [c.strip() for c in re.split(r"\|\||!!", l)]
        # remove attribute prefixes like 'scope="row" | 1' or 'rowspan="2"| X'
        parsed = []
        for c in cells:
            rs = 1
            m = re.match(r'^((?:[a-z]+="[^"]*"\s*)+)\|(?!\|)(.*)$', c)
            if m:
                attrs, c = m.group(1), m.group(2).strip()
                mm = re.search(r'rowspan="?(\d+)', attrs)
                if mm: rs = int(mm.group(1))
            parsed.append((c, rs))
        full = []
        col = 0
        it = iter(parsed)
        while col < 3:
            if col in span and span[col][0] > 0:
                full.append(span[col][1]); span[col][0] -= 1; col += 1; continue
            try:
                c, rs = next(it)
            except StopIteration:
                break
            if rs > 1: span[col] = [rs - 1, c]
            full.append(c); col += 1
        if len(full) < 3: continue
        rank = re.sub(r"\D", "", clean_wiki(full[0]))
        if not rank: continue
        title_raw = full[1]
        title = clean_wiki(title_raw).replace('"', "").strip()
        artist = clean_wiki(full[2])
        out.append({"rank": int(rank), "titolo": title, "artista": artist, "link": first_link(title_raw)})
    out.sort(key=lambda x: x["rank"])
    # rank ties keep order; ensure unique ranks
    return out[:TOP]

def parse_hpi(y):
    s = open(f"{RAW}/hpi{y}.htm", encoding="utf8", errors="ignore").read()
    items = re.findall(r"<li class='p-2[^']*'>(.*?)(?=</li>|<li|</ol>|</ul>)", s, flags=re.S)
    out = []
    for n, it in enumerate(items, 1):
        t = html.unescape(re.sub(r"<[^>]+>", "", it))
        t = re.sub(r"\s+", " ", t).strip()
        t = re.sub(r"\s*\[[^\]]*\]\s*$", "", t)
        if " - " not in t: continue
        title, artist = t.split(" - ", 1)
        artist = re.sub(r"\bunc\.", "feat.", artist)
        out.append({"rank": n, "titolo": title.strip(), "artista": artist.strip()})
        if len(out) >= TOP: break
    return out

data = {}
for y in range(1980, 2025):
    data[y] = {"usa": parse_bb(y), "italia": parse_hpi(y)}
json.dump(data, open(sys.argv[2], "w"), ensure_ascii=False, indent=0)
for y in (1980, 1995, 2021, 2024):
    print(y, [ (x["rank"], x["titolo"], x["artista"]) for x in data[y]["usa"][:4]])
    print(y, [ (x["rank"], x["titolo"], x["artista"]) for x in data[y]["italia"][:4]])
print("short:", [(y, len(d["usa"]), len(d["italia"])) for y, d in data.items() if len(d["usa"]) < TOP or len(d["italia"]) < TOP])
