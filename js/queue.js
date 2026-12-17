// Logica della coda, senza DOM: top X per anno, filtri per genere, stili della scaletta,
// modalità manuale. Riprende le funzioni del prototipo.

export const STYLES = {
  tempo:   { n: "Viaggio nel tempo", d: "Ogni anno in ordine di classifica.", seg: 60 },
  dj:      { n: "Set armonico", d: "Dentro ogni anno, tonalità vicine.", seg: 75 },
  mega:    { n: "Megamix", d: "Tagli brevi, anno dopo anno.", seg: 30 },
  energia: { n: "Salita di energia", d: "Dentro ogni anno, dal lento al veloce.", seg: 45 },
};

export const FADE = 3; // secondi di dissolvenza in uscita e in entrata
const DEC = { 197: "#ff8a5c", 198: "#b98cff", 199: "#35e0ff", 200: "#ffb627", 201: "#ff3d9a", 202: "#6dff8f" };
export const ROOT = { "1A": 8, "2A": 3, "3A": 10, "4A": 5, "5A": 0, "6A": 7, "7A": 2, "8A": 9, "9A": 4, "10A": 11, "11A": 6, "12A": 1,
  "1B": 11, "2B": 6, "3B": 1, "4B": 8, "5B": 3, "6B": 10, "7B": 5, "8B": 0, "9B": 7, "10B": 2, "11B": 9, "12B": 4 };
const NOTE = ["Do", "Do♯", "Re", "Mi♭", "Mi", "Fa", "Fa♯", "Sol", "La♭", "La", "Si♭", "Si"];

export const keyName = k => (k && k in ROOT ? NOTE[ROOT[k]] + (k.endsWith("A") ? " min" : " magg") : "—");
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
export const col = y => DEC[Math.floor(y / 10)] || "#35e0ff";
export const letter = i => (i < 26 ? String.fromCharCode(65 + i)
  : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

export const hasBpm = t => Number.isFinite(t.bpm) && t.bpm > 0;
export const hasKey = t => Boolean(t.key && t.key in ROOT);

// distanza sulla ruota Camelot (0 = stessa tonalità)
export function kd(a, b) {
  const n = Math.abs(parseInt(a) - parseInt(b)), d = Math.min(n, 12 - n);
  return d + (a.slice(-1) !== b.slice(-1) ? 1 : 0);
}
// il BPM più vicino al riferimento tra b, metà e doppio
export function fit(b, tb) {
  return [b, b / 2, b * 2].reduce((p, c) => (Math.abs(Math.log(c / tb)) < Math.abs(Math.log(p / tb)) ? c : p));
}
function median(a) {
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ordina i brani di UN anno secondo lo stile
// I brani senza BPM o tonalità restano in fondo all'anno, in ordine di classifica.
export function order(l, style) {
  if (!l.length || style === "tempo") return [...l];
  const need = style === "dj" ? t => hasBpm(t) && hasKey(t) : hasBpm;
  const known = l.filter(need), rest = l.filter(t => !need(t));
  return [...orderKnown(known, style), ...rest];
}

function orderKnown(l, style) {
  if (!l.length) return [];
  let o = [...l];
  const med = median(l.map(x => x.bpm));
  if (style === "tempo") return o;
  if (style === "energia") o.sort((a, b) => a.bpm - b.bpm);
  if (style === "mega") o.sort((a, b) => fit(a.bpm, med) - fit(b.bpm, med));
  if (style === "dj") {
    const rest = [...l].sort((a, b) => a.bpm - b.bpm);
    o = [rest.shift()];
    while (rest.length) {
      const c = o[o.length - 1];
      let bi = 0, bs = 1e9;
      rest.forEach((r, i) => {
        const s = kd(c.key, r.key) * 10 + Math.abs(fit(r.bpm, c.bpm) - c.bpm) / 2;
        if (s < bs) { bs = s; bi = i; }
      });
      o.push(rest.splice(bi, 1)[0]);
    }
  }
  return o;
}

// giudizio sul passaggio da a a b
export function transition(a, b, trans) {
  const how = trans === "cut" ? "taglio netto" : `dissolvenza ${FADE}s + ${FADE}s`;
  if (!hasBpm(a) || !hasBpm(b) || !hasKey(a) || !hasKey(b)) return { cls: "", txt: `→ ${how}` };
  const d = kd(a.key, b.key), gap = Math.abs(b.bpm - a.bpm) / a.bpm;
  const cls = d <= 1 && gap < 0.08 ? "ok" : d <= 2 && gap < 0.2 ? "mid" : "bad";
  const h = d <= 1 ? "tonalità compatibili" : d <= 2 ? "tonalità vicine" : "tonalità distanti";
  const v = gap < 0.08 ? "velocità simile" : gap < 0.2 ? "velocità un po' diversa" : "salto di velocità";
  return { cls, txt: `→ ${how} · ${h} · ${v}` };
}

// Primi X di OGNI anno del periodo, nella classifica scelta (punteggio più alto = posizione
// più alta), filtrati per genere. Un brano assente da quella classifica (punteggio 0) è escluso.
// Restituisce i gruppi per anno, i codici da jukebox (A1, A2… B1…) e il numero di candidati.
export function pick(tracks, st) {
  const groups = [], codes = {};
  let pool = 0;
  for (let y = st.from; y <= st.to; y++) {
    const all = tracks
      .filter(t => t.y === y && t.pop[st.chart] > 0 && (!st.genres.length || st.genres.includes(t.g)))
      .sort((a, b) => b.pop[st.chart] - a.pop[st.chart]);
    pool += all.length;
    const top = all.slice(0, st.x);
    if (top.length) {
      top.forEach((t, i) => (codes[t.id] = letter(groups.length) + (i + 1)));
      groups.push({ y, tracks: top });
    }
  }
  return { groups, codes, list: groups.flatMap(g => g.tracks), pool };
}

// Coda automatica: anno per anno, ordinata dentro l'anno secondo lo stile.
// Ogni voce: {id, start (s), dur (s)} — è anche la base della modalità manuale.
export function seedQueue(groups, st) {
  const S = STYLES[st.style];
  return groups
    .flatMap(g => order(g.tracks.filter(t => !st.off.includes(t.id)), st.style))
    .map(t => ({ id: t.id, start: 30, dur: S.seg }));
}

// Voci della coda pronte da suonare (solo quelle ancora presenti nella vetrina)
export function buildMix(manual, codes, byId) {
  return manual.filter(r => r.id in codes && byId[r.id]).map(r => ({ ...byId[r.id], start: r.start, dur: r.dur }));
}
