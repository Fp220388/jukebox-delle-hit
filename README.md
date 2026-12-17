# Jukebox delle hit

Web app personale a forma di jukebox rétro (cromature e neon). Scegli classifica, periodo,
"top X per anno" e generi: l'app prende i primi X di **ogni** anno del periodo
(top 3 per 5 anni = 15 brani), li mette in coda anno per anno e li suona da Spotify,
un brano dopo l'altro. Senza account suona una base sintetica con il ritmo e la tonalità
di ogni brano.

Sito statico: HTML, CSS e moduli ES, nessun server e nessun passo di build.
Funziona su GitHub Pages ed è pensato prima di tutto per il telefono.

## Come si usa

1. **Classifica, Dal, Al, Top per anno, Generi**: la vetrina mostra i cartellini anno per anno
   (codici A1, A2… B1…). Tocca un cartellino per toglierlo dalla coda o rimetterlo.
2. **Stile della scaletta**, applicato dentro ogni anno: Viaggio nel tempo (ordine di classifica),
   Set armonico (tonalità vicine), Megamix (tagli brevi), Salita di energia (dal lento al veloce).
3. **Transizione**: dissolvenza (abbassa un brano, poi alza il successivo: mai due brani insieme)
   o taglio netto.
4. **Coda**: in modalità *Automatica* segue lo stile; in *Manuale* puoi spostare i brani,
   scegliere da che secondo partono e quanto durano.
5. **Avvia** suona un'anteprima di 12 secondi per brano; **Completa** suona le durate della coda;
   **Ferma** ferma tutto.

Le scelte restano salvate nel browser (localStorage).

## Collegare Spotify

L'app usa solo il **Client ID**, con il flusso *Authorization Code + PKCE* eseguito tutto nel
browser. Il client secret non serve e non va mai messo nel repository.

1. Vai su <https://developer.spotify.com/dashboard> e crea un'app.
   Serve un account **Premium**: con le regole del 2026 l'app in modalità di sviluppo
   ("Personal") smette di funzionare se il proprietario non ha Premium.
2. Tra le API dell'app seleziona **Web API** e **Web Playback SDK**.
3. In **Redirect URIs** aggiungi l'indirizzo esatto della pagina, barra finale compresa:
   - `https://fp220388.github.io/jukebox-delle-hit/` (GitHub Pages)
   - `http://127.0.0.1:8000/` per le prove in locale (Spotify non accetta `localhost`:
     usa `127.0.0.1`; in HTTP sono ammessi solo gli indirizzi di loopback)
4. In **User Management** aggiungi gli account che useranno l'app (al massimo 5 in modalità
   di sviluppo). Il tuo account, se è il proprietario, è già incluso.
5. Copia il Client ID in `js/config.js` (`SPOTIFY_CLIENT_ID`). `SPOTIFY_REDIRECT_URI` può
   restare vuoto: in quel caso si usa l'indirizzo della pagina. Fai commit e push.
6. Apri l'app e premi **Collega Spotify**.

Token e refresh token restano nel `localStorage` del browser e vengono rinnovati in automatico.
Per scollegarti tocca di nuovo il pulsante.

### Riproduzione

- Sul computer l'app crea un dispositivo Spotify nel browser (Web Playback SDK) e ci suona
  i brani. Serve **Premium**: con un account Free compare un messaggio e resta disponibile
  la base dimostrativa.
- Su molti browser mobili il Web Playback SDK non funziona. In quel caso l'app comanda
  l'**app Spotify** del dispositivo: aprila, fai partire e fermare un brano qualsiasi, poi
  premi Avvia. In questa modalità il volume non è comandabile e i passaggi sono a taglio netto.
- **Abbinamento dei brani**: ricerca per titolo, artista principale e genere
  (`track:"…" artist:"…" genre:"…"`); se non trova nulla riprova senza genere, poi con una
  ricerca libera. Si sceglie il primo risultato
  il cui artista corrisponde, altrimenti il primo risultato. Gli abbinamenti restano in cache nel
  browser. I brani non trovati vengono segnalati nella coda e saltati.

### Regole Spotify considerate (verificate sui changelog ufficiali fino a dicembre 2026)

- Livello Personal (da dicembre 2026 è il nuovo nome della modalità di sviluppo): proprietario
  Premium, al massimo 5 utenti in lista, `GET /search` con `limit` massimo 10 (l'app ne chiede 5);
  il filtro `genre:` della ricerca vale per brani e artisti. Quota superata: errore 429 `QUOTA_EXCEEDED`.
- Il campo `product` del profilo non c'è più: l'app capisce se manca Premium
  dall'evento `account_error` dell'SDK e dal motivo `PREMIUM_REQUIRED` delle risposte.
- Redirect URI: HTTPS obbligatorio, tranne il loopback `127.0.0.1` / `[::1]`; niente `localhost`.
- Scope richiesti: `streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state`.

Riferimenti: [guida alla migrazione di febbraio 2026](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide),
[redirect URI](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri),
[PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow),
[changelog di dicembre 2026](https://developer.spotify.com/personal/documentation/web-api/references/changes/december-2026),
[Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk).

## Struttura

```
index.html               markup del jukebox
css/jukebox.css          stile (dal prototipo)
js/config.js             Client ID Spotify e redirect URI, da compilare
js/data.js               carica data/charts-demo.json
js/queue.js              top X per anno, generi, stili, modalità manuale (senza DOM)
js/players/player.js     interfaccia comune dei lettori
js/players/spotify.js    accesso PKCE, Web Playback SDK, ricerca e riproduzione
js/players/demo.js       base sintetica, usata senza account
js/players/apple.js      segnaposto per Apple Music (solo commenti)
js/ui.js                 vetrina, coda, disco, comandi e motore di riproduzione
data/charts-demo.json    dati dimostrativi
```

### Interfaccia dei lettori

```
connect()                    collega il servizio
isConnected()
findTrack({titolo, artista, genere}) -> id o null
play(id, inizioMs)
pause()
onStateChange(callback)
capabilities                 {fade: true/false}
```

Facoltativi: `unlock()` (sblocca l'audio dentro un tocco, utile su mobile), `setVolume(v)`
per la dissolvenza, `disconnect()`. Per aggiungere Apple Music si implementa
`js/players/apple.js` seguendo i commenti e lo si collega in `ui.js`.

### Dati

`data/charts-demo.json` contiene classifiche **dimostrative**, non reali:

```json
{
  "classifiche": [{"id": "globale", "nome": "Globale"}, …],
  "generi": {"pop": "Pop", …},
  "brani": [{"titolo": "…", "artista": "…", "anno": 1983, "bpm": 117,
             "tonalita": "11A", "genere": "pop",
             "punteggi": {"globale": 98, "usa": 99, "italia": 90}}]
}
```

`tonalita` è in notazione Camelot. Punteggio più alto = posizione più alta in quella classifica.
Per usare classifiche vere basta sostituire il file mantenendo lo stesso schema.

## Prova in locale

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Poi apri <http://127.0.0.1:8000/>. Aprire `index.html` come file non funziona, perché i moduli
ES e il caricamento del JSON richiedono un server.
