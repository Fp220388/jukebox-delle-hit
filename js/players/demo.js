// Lettore dimostrativo: la base sintetica del prototipo, senza account.
// Ogni "brano" è una base con il BPM e la tonalità del brano vero (cassa, charleston, basso, accordi).

import { Player } from "./player.js";
import { ROOT } from "../queue.js";

const AHEAD = 1.2; // secondi programmati in anticipo

export class DemoPlayer extends Player {
  constructor(tracks) {
    super("Demo");
    this.capabilities = { fade: true };
    this.tracks = tracks;
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.live = [];
    this.timer = null;
    this.cur = null;
  }

  async connect() { return true; }
  isConnected() { return true; }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }

  async findTrack({ titolo, artista }) {
    const norm = s => s.toLowerCase().trim();
    const t = this.tracks.find(x => norm(x.t) === norm(titolo) && norm(x.a) === norm(artista));
    return t ? `demo:${t.id}` : null;
  }

  async play(id, startMs = 0) {
    this.unlock();
    if (!this.ctx) throw new Error("Questo browser non supporta l'audio Web");
    this._stopVoices();
    const t = this.tracks[+String(id).split(":")[1]];
    if (!t) throw new Error("Brano demo sconosciuto");
    this.bus = this.ctx.createGain();
    this.bus.gain.value = this.vol ?? 1;
    this.bus.connect(this.master);
    const bpm = t.bpm > 0 ? t.bpm : 120, key = t.key in ROOT ? t.key : "8A"; // valori di riserva
    const beat = 60 / bpm;
    this.cur = {
      t, beat,
      f: 55 * Math.pow(2, (ROOT[key] + 3) % 12 / 12),
      minor: key.endsWith("A"),
      b: Math.floor(startMs / 1000 / beat),
      next: this.ctx.currentTime + 0.05,
    };
    this._tick();
    this.timer = setInterval(() => this._tick(), 250);
    this._emit({ tipo: "stato", inRiproduzione: true, posizioneMs: startMs });
  }

  async pause() {
    this._stopVoices();
    this._emit({ tipo: "stato", inRiproduzione: false });
  }

  async setVolume(v) {
    this.vol = v;
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  _tick() {
    const c = this.cur;
    if (!c) return;
    while (c.next < this.ctx.currentTime + AHEAD) {
      const bt = c.next, b = c.b;
      this._tone(bt, 150, 0.18, "sine", 0.7, 45);
      this._tone(bt + c.beat / 2, 6000, 0.04, "square", 0.04);
      if (b % 2 === 0) this._tone(bt, c.f * 2, c.beat * 0.9, "triangle", 0.3);
      if (b % 4 === 0) [1, c.minor ? 1.189 : 1.26, 1.498].forEach(r => this._tone(bt, c.f * 4 * r, c.beat * 1.8, "sawtooth", 0.05));
      c.b++;
      c.next += c.beat;
    }
    this.live = this.live.filter(o => o.end > this.ctx.currentTime);
  }

  _tone(t, f, dur, type, vol, drop) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (drop) o.frequency.exponentialRampToValueAtTime(drop, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.02);
    o.end = t + dur + 0.02;
    this.live.push(o);
  }

  _stopVoices() {
    clearInterval(this.timer);
    this.timer = null;
    this.cur = null;
    this.live.forEach(o => { try { o.stop(); } catch { /* già fermo */ } });
    this.live = [];
    if (this.bus) { this.bus.disconnect(); this.bus = null; }
  }
}
