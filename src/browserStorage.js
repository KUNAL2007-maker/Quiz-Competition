// Firebase can switch to a persistence provider before discovering that
// the browser refuses reads or writes. Check availability before switching.
function usable(browser, key) {
  try {
    const storage = browser[key];
    const probe = 'origin-storage-check';
    if (storage.getItem(probe) !== null) return false;
    storage.setItem(probe, '1');
    const readable = storage.getItem(probe) === '1';
    storage.removeItem(probe);
    return readable;
  } catch {
    return false;
  }
}

export function signInStorage(remember, browser = globalThis) {
  if (remember && usable(browser, 'localStorage')) return 'local';
  if (usable(browser, 'sessionStorage')) return 'session';
  return 'memory';
}

let pageAudio;
export function countdownSound() {
  if (pageAudio !== undefined) return pageAudio;
  try { return localStorage.getItem('origin-countdown-sound') !== 'off'; }
  catch { return true; }
}

export function saveCountdownSound(enabled) {
  try {
    localStorage.setItem('origin-countdown-sound', enabled ? 'on' : 'off');
    pageAudio = undefined;
    return true;
  } catch {
    pageAudio = enabled;
    return false;
  }
}
