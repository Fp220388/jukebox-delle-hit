// Lettore Apple Music: da implementare.
//
// Cosa servirà:
// - MusicKit JS v3 (https://js-cdn.music.apple.com/musickit/v3/musickit.js), caricato a richiesta
//   come fa spotify.js con il Web Playback SDK.
// - Un developer token (JWT firmato con la chiave MusicKit dell'Apple Developer Program).
//   Il JWT NON va generato nel browser né messo nel repository con la chiave privata:
//   va creato a parte, con scadenza, e solo il token (non la chiave) può stare in config.js.
// - class AppleMusicPlayer extends Player (vedi player.js), con:
//     connect()      MusicKit.configure({developerToken, app:{name:"Jukebox delle hit"}}) e
//                    music.authorize() per il Music User Token (serve un abbonamento Apple Music)
//     isConnected()  music.isAuthorized
//     findTrack({titolo, artista, genere})
//                    music.api.music("/v1/catalog/{storefront}/search",
//                      {term: `${titolo} ${artista}`, types: "songs", limit: 5})
//                    -> primo risultato con artista compatibile (a parità, quello con genreNames
//                    vicino al genere), id del catalogo o null
//     play(id, inizioMs)
//                    music.setQueue({song: id}), music.play(), poi music.seekToTime(inizioMs/1000)
//     pause()        music.pause()
//     setVolume(v)   music.volume = v      (capabilities.fade = true dove il browser lo consente;
//                    su iOS Safari il volume non è controllabile: lì fade = false)
//     onStateChange  eventi "playbackStateDidChange" e "nowPlayingItemDidChange" -> this._emit(...)
// - In ui.js: un secondo pulsante "Collega Apple Music" che sceglie questo lettore.
