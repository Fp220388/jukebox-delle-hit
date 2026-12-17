// Configurazione da compilare. Qui non va MAI il client secret: l'app usa solo il Client ID
// con il flusso Authorization Code + PKCE, tutto nel browser.

// Client ID dell'app creata su https://developer.spotify.com/dashboard
export const SPOTIFY_CLIENT_ID = "";

// Redirect URI: deve coincidere carattere per carattere con uno di quelli registrati
// nella dashboard Spotify (barra finale compresa). Esempi:
//   "https://<utente>.github.io/jukebox-delle-hit/"   (GitHub Pages, HTTPS obbligatorio)
//   "http://127.0.0.1:8000/"                           (prova in locale: Spotify non accetta "localhost")
// Lasciato vuoto, l'app usa l'indirizzo della pagina corrente senza query né frammento.
export const SPOTIFY_REDIRECT_URI = "";

export function redirectUri() {
  return SPOTIFY_REDIRECT_URI || location.origin + location.pathname;
}
