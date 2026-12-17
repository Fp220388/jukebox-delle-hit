// Interfaccia: vetrina, coda, disco, comandi e motore di riproduzione.
// Parla con i lettori solo attraverso l'interfaccia di players/player.js.

import { loadCharts } from "./data.js";
import { STYLES, FADE, keyName, mmss, col, transition, pick, seedQueue, buildMix, hasBpm, hasKey } from "./queue.js";
import { fadeVolume } from "./players/player.js";
import { DemoPlayer } from "./players/demo.js";
import { SpotifyPlayer } from "./players/spotify.js";

const $ = id => document.getElementById(id);
const LS_STATE = "jk.state.v2"; // v2: nuovi dati, gli id dei brani sono cambiati
const PREVIEW_S = 12;

const state = { from: 1995, to: 1999, x: 3, style: "tempo", chart: 0, genres: [], mode: "auto", manual: [], trans: "fade", off: [] };
let DATA, byId = {}, demo, spotify;
let groups = [], codes = {}, list = [], mix = [], poolN = 0;
let run = null;          // riproduzione in corso: {aborted, player}
let misses = new Set();  // id dei brani non trovati nel servizio
let busy = false;        // collegamento in corso

const active = () => (spotify?.isConnected() ? spotify : demo);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- messaggi ----------
function say(text, kind = "err") {
  const m = $("msg");
  if (!text) { m.hidden = true; return; }
  m.textContent = text;
  m.className = "msg" + (kind === "info" ? " info" : "");
  m.hidden = false;
}

// ---------- stato salvato ----------
function save() { try { localStorage.setItem(LS_STATE, JSON.stringify(state)); } catch { /* spazio pieno */ } }
function restore() {
  try {
    const d = JSON.parse(localStorage.getItem(LS_STATE) || "null");
    if (d && typeof d === "object") Object.assign(state, d);
  } catch { /* ignora */ }
  for (const k of ["genres", "manual", "off"]) if (!Array.isArray(state[k])) state[k] = [];
  if (!STYLES[state.style]) state.style = "tempo";
  if (!(state.chart in DATA.charts)) state.chart = 0;
  const clampY = y => Math.max(DATA.minYear, Math.min(DATA.maxYear, +y || DATA.minYear));
  state.from = clampY(state.from);
  state.to = clampY(state.to);
  state.x = Math.max(1, Math.min(15, +state.x || 3));
}

// ---------- coda ----------
function repick() {
  if (state.from > state.to) [state.from, state.to] = [state.to, state.from];
  ({ groups, codes, list, pool: poolN } = pick(DATA.tracks, state));
}
function refresh(reseed) {
  repick();
  if (reseed || state.mode === "auto") state.manual = seedQueue(groups, state);
  render();
}

// ---------- disegno ----------
function renderConnect() {
  const sp = spotify?.isConnected();
  $("connect").innerHTML = `<span class="lamp ${sp ? "on" : ""}"></span>${busy ? "Collegamento…" : sp ? "Spotify collegato" : "Collega Spotify"}`;
  $("connect").disabled = busy;
  let note;
  if (!SpotifyPlayer.configured) note = "Spotify non è configurato (Client ID in js/config.js). Intanto suona la base sintetica.";
  else if (sp) note = spotify.mode === "remote"
    ? "Comando l'app Spotify del dispositivo. Tocca di nuovo per scollegare."
    : "I brani suonano qui nel browser dal tuo Spotify Premium. Tocca di nuovo per scollegare.";
  else note = "Senza account senti una base sintetica con il ritmo e la tonalità di ogni brano.";
  $("connNote").textContent = note;
  $("demoBadge").textContent = `Classifiche di fine anno · audio: ${sp ? "Spotify" : "base sintetica"}`;
  $("transNote").textContent = active().capabilities.fade
    ? "La dissolvenza abbassa un brano e poi alza il successivo: due brani non suonano mai insieme."
    : "Con questo collegamento il volume non è comandabile: i passaggi saranno sempre a taglio netto.";
}

function render() {
  $("from").value = state.from; $("to").value = state.to; $("topx").value = state.x; $("chart").value = state.chart;
  renderConnect();
  document.querySelectorAll("#genres input").forEach(c => (c.checked = c.value ? state.genres.includes(c.value) : !state.genres.length));
  document.querySelectorAll("[name=style]").forEach(r => (r.checked = r.value === state.style));
  document.querySelectorAll("[name=trans]").forEach(r => (r.checked = r.value === state.trans));
  $("m_auto").checked = state.mode === "auto"; $("m_man").checked = state.mode === "man";

  const years = state.to - state.from + 1;
  $("chartNote").textContent = `Top ${state.x} per anno · ${DATA.charts[state.chart].nome} · ${state.from}–${state.to}`;
  const short = groups.length < years || groups.some(g => g.tracks.length < state.x);
  $("vetNote").textContent = `${list.length} brani da ${groups.length} ann${groups.length === 1 ? "o" : "i"} su ${years} (${poolN} candidati).`
    + (short ? ` Con questi generi alcuni anni hanno meno di ${state.x} brani in classifica.` : "")
    + " Tocca un cartellino per toglierlo dalla coda o rimetterlo.";
  $("strips").innerHTML = list.length
    ? groups.map(g => `<div class="yr num">${g.y}</div>` + g.tracks.map(t =>
      `<button type="button" class="strip" id="sp${t.id}" data-id="${t.id}" aria-pressed="${!state.off.includes(t.id)}"><span class="code num">${codes[t.id]}</span><span class="txt"><span class="t">${esc(t.t)}</span><span class="a">${esc(t.a)}</span><span class="m num">${t.pos[state.chart] ? `#${t.pos[state.chart]} · ` : ""}${hasBpm(t) ? `${t.bpm} BPM · ` : ""}${esc(DATA.genres[t.g] || t.g)}</span></span></button>`).join("")).join("")
    : `<p class="hint" style="margin:6px">Nessun brano con questi filtri. Allarga gli anni o i generi.</p>`;

  const S = STYLES[state.style], man = state.mode === "man";
  mix = buildMix(state.manual, codes, byId);
  $("mixTitle").textContent = S.n + (man ? " · ritoccata a mano" : "");
  const tot = mix.reduce((s, m) => s + m.dur, 0), bp = mix.filter(hasBpm).map(m => m.bpm);
  $("sum").innerHTML = mix.length
    ? [`<b class="num">${mix.length}</b> brani`, `durata <b class="num">${mmss(tot)}</b>`, ...(bp.length ? [`<b class="num">${Math.min(...bp)}–${Math.max(...bp)}</b> BPM`] : [])].map(p => `<span class="pill">${p}</span>`).join("")
    : "";
  $("tl").innerHTML = mix.map((m, i) => `<div id="tl${i}" style="flex:${m.dur};background:${col(m.y)};color:${col(m.y)}"></div>`).join("");
  const trans = active().capabilities.fade ? state.trans : "cut";
  $("steps").innerHTML = mix.length ? mix.map((m, i) => {
    const tr = mix[i + 1] ? transition(m, mix[i + 1], trans) : null;
    const yr = !i || mix[i - 1].y !== m.y ? `<div class="qyr num">${m.y}</div>` : "";
    const miss = misses.has(m.id);
    return yr + `<div class="step${miss ? " miss" : ""}" id="st${i}"><span class="code num">${codes[m.id]}</span><div><b>${esc(m.t)}</b> <span class="ar">${esc(m.a)}</span>
    <div class="tags">${m.pos[state.chart] ? `<span class="tag num">#${m.pos[state.chart]} ${esc(DATA.charts[state.chart].nome)}</span>` : ""}${hasBpm(m) ? `<span class="tag num">${m.bpm} BPM</span>` : ""}${hasKey(m) ? `<span class="tag">${keyName(m.key)}</span>` : ""}<span class="tag num">da ${mmss(m.start)} per ${m.dur}s</span></div>
    ${miss ? `<div class="miss-note">Non trovato su ${active().name}: verrà saltato.</div>` : ""}
    ${man ? `<div class="edit"><button type="button" class="chromebtn" data-mv="-1" data-i="${i}" aria-label="Sposta su" ${i ? "" : "disabled"}>↑</button><button type="button" class="chromebtn" data-mv="1" data-i="${i}" aria-label="Sposta giù" ${i < mix.length - 1 ? "" : "disabled"}>↓</button>
      <div class="field"><label for="cs${i}">Inizio s</label><input id="cs${i}" type="number" min="0" max="600" value="${m.start}" data-k="start" data-i="${i}" inputmode="numeric"></div>
      <div class="field"><label for="cd${i}">Durata s</label><input id="cd${i}" type="number" min="5" max="600" value="${m.dur}" data-k="dur" data-i="${i}" inputmode="numeric"></div>
      <button type="button" class="chromebtn" data-rm="${i}" aria-label="Togli dalla coda">Togli</button></div>` : ""}
    ${tr ? `<div class="tr ${tr.cls}">${tr.txt}</div>` : ""}</div></div>`;
  }).join("") : `<p class="hint">La coda è vuota. Tocca un cartellino in vetrina.</p>`;
  save();
  if (!run) idle();
}

function idle(text) {
  const m = mix[0];
  $("lab").textContent = m ? codes[m.id] : "–";
  $("lab").style.background = m ? col(m.y) : "";
  $("nowT").textContent = text || (mix.length ? "Scegli e premi Avvia" : "Coda vuota");
  $("nowA").textContent = "La macchina suona la coda, un brano dopo l'altro";
  const a = $("arc");
  a.style.transition = "none";
  a.style.strokeDashoffset = 641;
  $("disc").classList.remove("spin");
}

function clearOn() { document.querySelectorAll(".on").forEach(e => e.classList.remove("on")); }

function show(i, D) {
  const m = mix[i];
  clearOn();
  $("st" + i)?.classList.add("on");
  $("tl" + i)?.classList.add("on");
  $("sp" + m.id)?.classList.add("on");
  $("st" + i)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  $("lab").textContent = codes[m.id];
  $("lab").style.background = col(m.y);
  $("nowT").textContent = m.t;
  const next = mix.slice(i + 1).find(x => !misses.has(x.id));
  $("nowA").textContent = `${m.a} · ${m.y}` + (next ? ` · poi ${codes[next.id]}` : "");
  const a = $("arc");
  a.style.color = a.style.stroke = col(m.y);
  a.style.transition = "none";
  a.style.strokeDashoffset = 641;
  a.getBoundingClientRect();
  a.style.transition = `stroke-dashoffset ${D}s linear`;
  a.style.strokeDashoffset = 0;
  $("disc").classList.add("spin");
}

// ---------- motore: un solo lettore, un brano alla volta, mai sovrapposti ----------
function wait(ms, r) {
  return new Promise(resolve => {
    if (r.aborted) return resolve();
    const t = setTimeout(resolve, Math.max(0, ms));
    r.wake = () => { clearTimeout(t); resolve(); };
  });
}

function stop() {
  if (run) {
    run.aborted = true;
    run.wake?.();
    const p = run.player;
    run = null;
    p.pause().catch(() => {}).finally(() => p.setVolume(1).catch(() => {}));
  }
  clearOn();
  idle();
}

async function playMix(limit) {
  stop();
  if (!mix.length) return;
  const player = active();
  player.unlock(); // dentro il tocco: serve ai browser mobili
  const r = { aborted: false, player };
  run = r;
  say("");
  const items = [...mix];
  try {
    // 1) abbina i brani al servizio
    const ids = [];
    misses = new Set();
    for (let i = 0; i < items.length; i++) {
      if (r.aborted) return;
      if (player !== demo) $("nowT").textContent = `Cerco i brani su ${player.name}… ${i + 1}/${items.length}`;
      const id = await player.findTrack({ titolo: items[i].t, artista: items[i].a, genere: items[i].g });
      ids.push(id);
      if (!id) misses.add(items[i].id);
    }
    if (misses.size) { run = null; render(); run = r; }
    if (ids.every(x => !x)) throw new Error(`Nessun brano della coda è stato trovato su ${player.name}.`);

    // 2) suona la coda
    const fade = player.capabilities.fade && state.trans === "fade";
    let first = true;
    for (let i = 0; i < items.length; i++) {
      if (r.aborted) return;
      if (!ids[i]) continue;
      const m = items[i];
      const D = limit ? Math.min(m.dur, limit) : m.dur;
      const F = fade ? Math.min(FADE, D / 3) : 0;
      if (F && !first) await player.setVolume(0);
      else await player.setVolume(1);
      if (r.aborted) return;
      await player.play(ids[i], m.start * 1000);
      if (r.aborted) return;
      show(i, D);
      const t0 = performance.now();
      if (F && !first) await fadeVolume(player, 0, 1, F * 1000, r);
      first = false;
      await wait(D * 1000 - F * 1000 - (performance.now() - t0), r);
      if (F) await fadeVolume(player, 1, 0, F * 1000, r);
    }
    if (!r.aborted) stop();
  } catch (e) {
    if (r.aborted) return;
    console.error(e);
    say(e.message || String(e));
    stop();
  }
}

// ---------- collegamento Spotify ----------
async function connectSpotify() {
  busy = true; renderConnect();
  try {
    await spotify.connect();
    misses = new Set();
  } catch (e) {
    say(e.message || String(e));
  } finally {
    busy = false;
    render();
  }
}

function onPlayerEvent(ev) {
  if (ev.tipo === "errore") { say(ev.messaggio); if (run?.player === spotify && !spotify.isConnected()) stop(); renderConnect(); }
  if (ev.tipo === "avviso") say(ev.messaggio, "info");
  if (ev.tipo === "disconnesso") renderConnect();
}

// ---------- comandi ----------
function wire() {
  for (let y = DATA.minYear; y <= DATA.maxYear; y++) for (const id of ["from", "to"]) $(id).add(new Option(y, y));
  DATA.charts.forEach((c, i) => $("chart").add(new Option(c.nome, i)));
  $("genres").innerHTML = `<label><input class="sr" type="checkbox" id="g_all" value="">Tutti</label>`
    + Object.entries(DATA.genres).map(([k, n]) => `<label><input class="sr" type="checkbox" id="g_${k}" value="${k}">${esc(n)}</label>`).join("");
  $("styles").innerHTML = Object.entries(STYLES).map(([k, s]) => `<label><input class="sr" type="radio" name="style" id="s_${k}" value="${k}">${s.n}<small>${s.d}</small></label>`).join("");

  $("from").onchange = e => { state.from = +e.target.value; state.off = []; stop(); refresh(1); };
  $("to").onchange = e => { state.to = +e.target.value; state.off = []; stop(); refresh(1); };
  $("chart").onchange = e => { state.chart = +e.target.value; state.off = []; stop(); refresh(1); };
  $("topx").onchange = e => { state.x = Math.max(1, Math.min(15, Math.round(+e.target.value) || 3)); stop(); refresh(1); };
  $("genres").onchange = e => {
    const v = e.target.value;
    state.genres = !v ? [] : state.genres.includes(v) ? state.genres.filter(g => g !== v) : [...state.genres, v];
    state.off = []; stop(); refresh(1);
  };
  $("styles").onchange = e => { state.style = e.target.value; stop(); refresh(state.mode === "auto"); };
  $("trans").onchange = e => { state.trans = e.target.value; stop(); render(); };
  document.querySelectorAll("[name=mode]").forEach(r => (r.onchange = e => { state.mode = e.target.value; stop(); refresh(0); }));

  $("connect").onclick = () => {
    if (!SpotifyPlayer.configured) { say("Manca il Client ID di Spotify: inseriscilo in js/config.js (vedi README)."); return; }
    if (spotify.isConnected()) {
      if (confirm("Scollegare Spotify da questo dispositivo?")) { stop(); spotify.disconnect().then(() => { misses = new Set(); render(); }); }
      return;
    }
    spotify.unlock();
    connectSpotify();
  };

  $("strips").addEventListener("click", e => {
    const b = e.target.closest(".strip");
    if (!b) return;
    stop();
    const id = +b.dataset.id, S = STYLES[state.style];
    if (state.off.includes(id)) {
      state.off = state.off.filter(x => x !== id);
      if (state.mode === "man") state.manual.push({ id, start: 30, dur: S.seg });
    } else {
      state.off.push(id);
      state.manual = state.manual.filter(r => r.id !== id);
    }
    if (state.mode === "auto") state.manual = seedQueue(groups, state);
    render();
  });
  $("steps").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    stop();
    const m = state.manual.filter(r => r.id in codes); // stesso ordine della coda mostrata
    if (b.dataset.mv) {
      const i = +b.dataset.i, j = i + +b.dataset.mv;
      [m[i], m[j]] = [m[j], m[i]];
      state.manual = m;
    }
    if (b.dataset.rm) {
      const r = m.splice(+b.dataset.rm, 1)[0];
      state.manual = m;
      if (r) state.off.push(r.id);
    }
    render();
  });
  $("steps").addEventListener("change", e => {
    const el = e.target;
    if (!el.dataset.k) return;
    const k = el.dataset.k, lim = k === "dur" ? [5, 600] : [0, 600];
    const m = state.manual.filter(r => r.id in codes);
    m[+el.dataset.i][k] = Math.max(lim[0], Math.min(lim[1], Math.round(+el.value) || lim[0]));
    state.manual = m;
    stop();
    render();
  });

  $("prevBtn").onclick = () => playMix(PREVIEW_S);
  $("playBtn").onclick = () => playMix(0);
  $("stopBtn").onclick = stop;
}

// ---------- avvio ----------
async function boot() {
  try {
    DATA = await loadCharts();
  } catch (e) {
    $("nowT").textContent = "Dati non disponibili";
    say(`${e.message}. Apri l'app da un server (GitHub Pages o http://127.0.0.1), non come file locale.`);
    return;
  }
  byId = Object.fromEntries(DATA.tracks.map(t => [t.id, t]));
  demo = new DemoPlayer(DATA.tracks);
  spotify = new SpotifyPlayer();
  spotify.onStateChange(onPlayerEvent);
  restore();
  wire();
  const keep = state.mode === "man" && state.manual.length;
  repick();
  if (!keep) state.manual = seedQueue(groups, state);
  render();

  if (SpotifyPlayer.configured) {
    try {
      if (await spotify.completeLogin()) say("Spotify collegato. Premi Avvia.", "info");
    } catch (e) {
      say(e.message || String(e));
    }
    if (spotify.hasSession()) connectSpotify();
  }
}

boot();
