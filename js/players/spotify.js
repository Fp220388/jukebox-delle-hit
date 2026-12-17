// Lettore Spotify: accesso con Authorization Code + PKCE (solo Client ID, niente secret),
// riproduzione con il Web Playback SDK come dispositivo nel browser, ricerca dei brani.
//
// Regole attuali di Spotify (changelog fino a dicembre 2026) di cui il codice tiene conto:
// - redirect URI in HTTPS, o http://127.0.0.1:<porta> in locale; "localhost" non è accettato.
// - livello "Personal" (ex modalità di sviluppo): il proprietario dell'app deve avere Premium e
//   possono accedere solo gli utenti in lista (al massimo 5), gestiti nella dashboard.
// - GET /search: limit massimo 10 (predefinito 5); il filtro genre: vale per brani e artisti.
// - quota superata: 429 con reason "QUOTA_EXCEEDED".
// - il campo "product" del profilo utente non è più disponibile: per sapere se l'account è
//   Premium ci si affida all'evento account_error del Web Playback SDK e al motivo
//   PREMIUM_REQUIRED delle risposte di riproduzione.

import { Player } from "./player.js";
import { SPOTIFY_CLIENT_ID, redirectUri } from "../config.js";

const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1";
const SDK_URL = "https://sdk.scdn.co/spotify-player.js";
const SCOPES = [
  "streaming",                   // Web Playback SDK
  "user-read-email",             // Web Playback SDK
  "user-read-private",           // Web Playback SDK
  "user-read-playback-state",    // elenco dispositivi
  "user-modify-playback-state",  // play, pausa, volume, trasferimento
].join(" ");

const LS_TOKEN = "jk.spotify.token";
const LS_PKCE = "jk.spotify.pkce";
const LS_MATCH = "jk.spotify.match.v2";
// generi del dataset -> nome del genere per il filtro genre: della ricerca Spotify
const GENRE_Q = { pop: "pop", rock: "rock", dance: "dance", hiphop: "hip hop", latin: "latin" };

const MSG = {
  noClientId: "Manca il Client ID di Spotify: inseriscilo in js/config.js (vedi README).",
  premium: "Per suonare i brani interi nel browser Spotify richiede un account Premium. Con questo account puoi usare la base dimostrativa.",
  allowlist: "Questo account Spotify non è tra gli utenti autorizzati dell'app. Aggiungilo nella dashboard Spotify (User Management, massimo 5 utenti).",
  expired: "La sessione Spotify è scaduta: premi di nuovo «Collega Spotify».",
  unsupported: "Questo browser non può suonare Spotify dentro la pagina (succede su molti telefoni). Apri l'app Spotify su questo dispositivo, fai partire e fermare un brano qualsiasi, poi premi Avvia: il jukebox la comanderà da qui, senza dissolvenze.",
  noDevice: "Nessun dispositivo Spotify attivo. Apri l'app Spotify, fai partire e fermare un brano, poi riprova.",
};

// ---------- utilità PKCE ----------
function randomString(len = 64) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const v = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(v, x => chars[x % chars.length]).join("");
}
async function challengeFor(verifier) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class SpotifyError extends Error {
  constructor(message, status, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

export class SpotifyPlayer extends Player {
  constructor() {
    super("Spotify");
    this.capabilities = { fade: true };
    this.sdk = null;
    this.deviceId = null;
    this.mode = null;       // "sdk" = il browser è il dispositivo; "remote" = comanda l'app Spotify
    this._refreshing = null;
    this._ready = false;
  }

  static get configured() { return Boolean(SPOTIFY_CLIENT_ID); }

  // ---------- token ----------
  _load() { try { return JSON.parse(localStorage.getItem(LS_TOKEN)); } catch { return null; } }
  _save(t) {
    const old = this._load() || {};
    localStorage.setItem(LS_TOKEN, JSON.stringify({
      access_token: t.access_token,
      refresh_token: t.refresh_token || old.refresh_token, // il rinnovo può non restituirne uno nuovo
      expires_at: Date.now() + (t.expires_in || 3600) * 1000,
      scope: t.scope || old.scope,
    }));
  }
  _clear() { localStorage.removeItem(LS_TOKEN); }
  hasSession() { return Boolean(this._load()?.refresh_token); }

  async _tokenRequest(params) {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID, ...params }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new SpotifyError(body.error_description || body.error || `Errore token ${res.status}`, res.status, body.error);
    return body;
  }

  async token() {
    const t = this._load();
    if (!t) throw new SpotifyError(MSG.expired, 401);
    if (Date.now() < t.expires_at - 60_000) return t.access_token;
    return this._refresh();
  }

  _refresh() {
    if (!this._refreshing) {
      this._refreshing = (async () => {
        const t = this._load();
        if (!t?.refresh_token) throw new SpotifyError(MSG.expired, 401);
        try {
          this._save(await this._tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token }));
          return this._load().access_token;
        } catch (e) {
          if (e.status === 400 || e.status === 401) { // invalid_grant: refresh token revocato o scaduto
            this._clear();
            this._ready = false;
            this._emit({ tipo: "errore", messaggio: MSG.expired });
            throw new SpotifyError(MSG.expired, 401);
          }
          throw e;
        }
      })().finally(() => { this._refreshing = null; });
    }
    return this._refreshing;
  }

  // ---------- accesso ----------
  async login() {
    if (!SPOTIFY_CLIENT_ID) throw new Error(MSG.noClientId);
    const verifier = randomString(64), state = randomString(16);
    localStorage.setItem(LS_PKCE, JSON.stringify({ verifier, state, redirect: redirectUri() }));
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: SPOTIFY_CLIENT_ID,
      scope: SCOPES,
      redirect_uri: redirectUri(),
      state,
      code_challenge_method: "S256",
      code_challenge: await challengeFor(verifier),
    });
    location.assign(url.toString());
    return new Promise(() => {}); // la pagina sta cambiando
  }

  // Da chiamare all'avvio: se l'URL contiene il ritorno dal login, scambia il codice con i token.
  // Restituisce true se ha appena completato un accesso.
  async completeLogin() {
    const q = new URLSearchParams(location.search);
    if (!q.has("code") && !q.has("error")) return false;
    const saved = JSON.parse(localStorage.getItem(LS_PKCE) || "null");
    localStorage.removeItem(LS_PKCE);
    history.replaceState(null, "", location.pathname + location.hash);
    if (q.has("error")) {
      throw new Error(q.get("error") === "access_denied" ? "Accesso a Spotify annullato." : `Spotify ha rifiutato l'accesso: ${q.get("error")}`);
    }
    if (!saved || saved.state !== q.get("state")) throw new Error("Risposta di accesso non valida: riprova a collegare Spotify.");
    this._save(await this._tokenRequest({
      grant_type: "authorization_code",
      code: q.get("code"),
      redirect_uri: saved.redirect,
      code_verifier: saved.verifier,
    }));
    return true;
  }

  // ---------- API ----------
  async api(path, { method = "GET", body, query, retry = true } = {}) {
    const url = new URL(API + path);
    if (query) for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, v);
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${await this.token()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retry) { await this._refresh(); return this.api(path, { method, body, query, retry: false }); }
    if (res.status === 429 && retry && res.headers.get("Retry-After")) {
      await sleep(Math.min(10, +res.headers.get("Retry-After") || 2) * 1000);
      return this.api(path, { method, body, query, retry: false });
    }
    if (res.status === 204 || res.status === 202) return null;
    const text = await res.text();
    const data = text ? (() => { try { return JSON.parse(text); } catch { return { raw: text }; } })() : null;
    if (!res.ok) {
      const reason = data?.error?.reason;
      let msg = data?.error?.message || `Errore Spotify ${res.status}`;
      if (reason === "PREMIUM_REQUIRED") msg = MSG.premium;
      else if (reason === "NO_ACTIVE_DEVICE") msg = MSG.noDevice;
      else if (reason === "QUOTA_EXCEEDED") msg = "Hai superato la quota di richieste a Spotify del livello Personal: riprova più tardi.";
      else if (res.status === 403 && /user may not be registered|not registered|developer/i.test(msg)) msg = MSG.allowlist;
      throw new SpotifyError(msg, res.status, reason);
    }
    return data;
  }

  // ---------- interfaccia Player ----------
  isConnected() { return this._ready && this.hasSession(); }

  async connect() {
    if (!SPOTIFY_CLIENT_ID) throw new Error(MSG.noClientId);
    if (!this.hasSession()) return this.login();
    await this.token();
    try {
      this.user = await this.api("/me");
    } catch (e) {
      if (e.status === 403) throw new SpotifyError(MSG.allowlist, 403);
      throw e;
    }
    try {
      await this._initSdk();
      this.mode = "sdk";
      this.capabilities = { fade: true };
    } catch (e) {
      if (e.reason === "premium") { this._ready = false; throw e; }
      // browser senza supporto (tipico su mobile): si comanda l'app Spotify del dispositivo
      this.mode = "remote";
      this.capabilities = { fade: false };
      this._emit({ tipo: "avviso", messaggio: MSG.unsupported });
    }
    this._ready = true;
    this._emit({ tipo: "connesso", modo: this.mode });
    return true;
  }

  async disconnect() {
    try { this.sdk?.disconnect(); } catch { /* niente */ }
    this.sdk = null;
    this.deviceId = null;
    this._ready = false;
    this._clear();
    this._emit({ tipo: "disconnesso" });
  }

  unlock() {
    // Sui browser mobili il primo play deve nascere da un gesto dell'utente.
    try { this.sdk?.activateElement?.(); } catch { /* facoltativo */ }
  }

  async findTrack({ titolo, artista, genere }) {
    const key = `${titolo}|${artista}`.toLowerCase();
    const cache = JSON.parse(localStorage.getItem(LS_MATCH) || "{}");
    if (cache[key]) return cache[key];
    const main = artista.split(/\s+(?:ft\.?|feat\.?|featuring|e|and|&|x|con)\s+/i)[0].trim();
    const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const want = norm(main);
    const clean = s => s.replace(/"/g, "");
    // dalla più precisa alla più larga: titolo + artista + genere, poi senza genere, poi testo libero
    const g = GENRE_Q[genere] || genere;
    const tries = [
      ...(g ? [`track:"${clean(titolo)}" artist:"${clean(main)}" genre:"${clean(g)}"`] : []),
      `track:"${clean(titolo)}" artist:"${clean(main)}"`,
      `${clean(titolo)} ${clean(main)}`,
    ];
    for (const q of tries) {
      const data = await this.api("/search", { query: { q, type: "track", limit: 5 } });
      const items = (data?.tracks?.items || []).filter(Boolean);
      if (!items.length) continue;
      // il primo risultato il cui artista corrisponde; altrimenti il primo in assoluto
      const best = items.find(it => it.artists?.some(a => norm(a.name).includes(want) || want.includes(norm(a.name)))) || items[0];
      cache[key] = best.uri;
      localStorage.setItem(LS_MATCH, JSON.stringify(cache));
      return best.uri;
    }
    return null;
  }

  async play(uri, startMs = 0) {
    const body = { uris: [uri], position_ms: Math.max(0, Math.round(startMs)) };
    const device = this.mode === "sdk" ? this.deviceId : await this._remoteDevice();
    try {
      await this.api("/me/player/play", { method: "PUT", query: { device_id: device }, body });
    } catch (e) {
      if (e.status === 404 && this.mode === "sdk") {
        // il dispositivo del browser non è ancora "attivo": trasferisci e riprova
        await this.api("/me/player", { method: "PUT", body: { device_ids: [device], play: false } });
        await sleep(400);
        await this.api("/me/player/play", { method: "PUT", query: { device_id: device }, body });
      } else throw e;
    }
  }

  async pause() {
    if (this.mode === "sdk" && this.sdk) return this.sdk.pause().catch(() => {});
    try { await this.api("/me/player/pause", { method: "PUT" }); } catch { /* già in pausa */ }
  }

  async setVolume(v) {
    if (this.mode === "sdk" && this.sdk) await this.sdk.setVolume(Math.max(0, Math.min(1, v)));
  }

  // ---------- Web Playback SDK ----------
  async _remoteDevice() {
    const data = await this.api("/me/player/devices");
    const list = data?.devices || [];
    const d = list.find(x => x.is_active) || list.find(x => x.type === "Smartphone") || list[0];
    if (!d) throw new SpotifyError(MSG.noDevice, 404, "NO_ACTIVE_DEVICE");
    return d.id;
  }

  _loadSdk() {
    if (window.Spotify?.Player) return Promise.resolve();
    if (!this._sdkLoading) {
      this._sdkLoading = new Promise((resolve, reject) => {
        window.onSpotifyWebPlaybackSDKReady = resolve;
        const s = document.createElement("script");
        s.src = SDK_URL;
        s.async = true;
        s.onerror = () => reject(new Error("Impossibile caricare il Web Playback SDK di Spotify"));
        document.head.appendChild(s);
      });
    }
    return this._sdkLoading;
  }

  async _initSdk() {
    if (this.sdk && this.deviceId) return;
    await this._loadSdk();
    const player = new window.Spotify.Player({
      name: "Jukebox delle hit",
      getOAuthToken: cb => { this.token().then(cb).catch(() => {}); },
      volume: 1,
    });
    this.sdk = player;
    const ready = new Promise((resolve, reject) => {
      const fail = (reason, message) => { const e = new SpotifyError(message, 0, reason); reject(e); };
      player.addListener("ready", ({ device_id }) => { this.deviceId = device_id; resolve(); });
      player.addListener("not_ready", () => { this._emit({ tipo: "avviso", messaggio: "Il lettore Spotify nel browser si è disconnesso: riprova tra poco." }); });
      player.addListener("initialization_error", ({ message }) => fail("unsupported", message));
      player.addListener("authentication_error", ({ message }) => {
        this._emit({ tipo: "errore", messaggio: MSG.expired });
        fail("auth", message);
      });
      player.addListener("account_error", () => {
        this._emit({ tipo: "errore", messaggio: MSG.premium });
        fail("premium", MSG.premium);
      });
      player.addListener("playback_error", ({ message }) => {
        this._emit({ tipo: "errore", messaggio: `Errore di riproduzione Spotify: ${message}` });
      });
      player.addListener("player_state_changed", s => {
        if (s) this._emit({ tipo: "stato", inRiproduzione: !s.paused, posizioneMs: s.position });
      });
      setTimeout(() => fail("timeout", "Il lettore Spotify non ha risposto"), 12_000);
    });
    const ok = await player.connect();
    if (!ok) {
      this.sdk = null;
      throw new SpotifyError("Connessione del lettore non riuscita", 0, "unsupported");
    }
    try {
      await ready;
    } catch (e) {
      try { player.disconnect(); } catch { /* niente */ }
      this.sdk = null;
      throw e;
    }
  }
}
