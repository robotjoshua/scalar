// Entry point: start the game, then register the offline cache when served over http(s).
import './game.js';

try {
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol) && !/claude/.test(location.hostname))
    navigator.serviceWorker.register('sw.js').catch(() => {});
} catch (e) {}
