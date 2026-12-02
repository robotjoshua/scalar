// Entry point: start the game, then register the offline cache when served over http(s).
// IBM Plex Sans + Mono, latin subset, inlined into the single-file build so the type works offline
import '@fontsource/ibm-plex-sans/latin-300.css';
import '@fontsource/ibm-plex-sans/latin-300-italic.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './game.js';

try {
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol) && !/claude/.test(location.hostname))
    navigator.serviceWorker.register('sw.js').catch(() => {});
} catch (e) {}
