// Carica le classifiche (data/charts-demo.json) e le porta nella forma interna usata da queue.js e ui.js.
//
// Schema di data/charts-demo.json:
//   classifiche: [{id, nome}]           l'ordine decide l'indice usato nei punteggi
//   generi:      {chiave: nome}
//   brani:       [{titolo, artista, anno, genere,
//                  bpm, tonalita (Camelot, es. "8A")       facoltativi: null se non noti
//                  punteggi:  {<id classifica>: numero}   più alto = più in alto; 0 = assente
//                  posizioni: {<id classifica>: numero}}] posizione mostrata (#1, #2…), facoltativa

export async function loadCharts(url = "data/charts-demo.json") {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Impossibile leggere ${url} (${res.status})`);
  const raw = await res.json();
  const charts = raw.classifiche;
  const tracks = raw.brani.map((b, id) => ({
    id,
    t: b.titolo,
    a: b.artista,
    y: b.anno,
    bpm: b.bpm,
    key: b.tonalita,
    g: b.genere,
    pop: charts.map(c => b.punteggi?.[c.id] ?? 0),
    pos: charts.map(c => b.posizioni?.[c.id] ?? null),
  }));
  const years = tracks.map(t => t.y);
  return {
    note: raw.nota || "",
    charts,
    genres: raw.generi,
    tracks,
    minYear: Math.min(...years),
    maxYear: Math.max(...years),
  };
}
