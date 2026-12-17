// Interfaccia comune dei lettori. Ogni servizio (demo, Spotify, in futuro Apple Music)
// estende questa classe; ui.js parla solo con questi metodi.
//
//   connect()                    -> Promise<boolean>  collega il servizio (può reindirizzare al login)
//   isConnected()                -> boolean
//   findTrack({titolo, artista, genere}) -> Promise<string|null>  id del brano nel servizio, o null
//                                   (genere è la chiave del dataset, es. "hiphop"; facoltativo)
//   play(id, inizioMs)           -> Promise  suona il brano da inizioMs (sostituisce quello in corso)
//   pause()                      -> Promise
//   onStateChange(callback)      -> funzione per annullare l'iscrizione
//                                   callback({tipo, messaggio?, inRiproduzione?, posizioneMs?})
//   capabilities                 -> {fade: boolean}  true se setVolume è affidabile
//
// Facoltativi (con implementazione di base qui sotto):
//   unlock()      da chiamare dentro un gesto dell'utente (tocco): sblocca l'audio su mobile
//   setVolume(v)  0..1, usato per la dissolvenza quando capabilities.fade è true
//   disconnect()

export class Player {
  constructor(name) {
    this.name = name;
    this.capabilities = { fade: false };
    this._subs = new Set();
  }
  async connect() { throw new Error("connect() non implementato"); }
  isConnected() { return false; }
  async findTrack(_q) { return null; }
  async play(_id, _startMs = 0) { throw new Error("play() non implementato"); }
  async pause() {}
  async setVolume(_v) {}
  unlock() {}
  async disconnect() {}
  onStateChange(cb) {
    this._subs.add(cb);
    return () => this._subs.delete(cb);
  }
  _emit(state) {
    for (const cb of this._subs) {
      try { cb(state); } catch (e) { console.error(e); }
    }
  }
}

// Dissolvenza generica: porta il volume da `from` a `to` in `ms`, a piccoli passi.
// Si interrompe se `signal` viene annullato.
export async function fadeVolume(player, from, to, ms, signal) {
  if (!player.capabilities.fade || ms <= 0) return;
  const steps = Math.max(1, Math.round(ms / 150));
  for (let i = 1; i <= steps; i++) {
    if (signal?.aborted) return;
    await player.setVolume(from + ((to - from) * i) / steps);
    await new Promise(r => setTimeout(r, ms / steps));
  }
}
