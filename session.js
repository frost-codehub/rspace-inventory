// The RSpace API key lives only in sessionStorage (gone with the tab) and is
// dropped after `idleMs` without activity. Storage and clock are injected so
// the expiry rule is unit-testable.
const KEY = "rspaceKey";
const TOUCHED = "rspaceKeyTouched";

export function createSession(storage, now, idleMs = 30 * 60 * 1000) {
  const clear = () => {
    storage.removeItem(KEY);
    storage.removeItem(TOUCHED);
  };
  const getKey = () => {
    const key = storage.getItem(KEY);
    if (key === null) return null;
    if (now() - Number(storage.getItem(TOUCHED)) > idleMs) {
      clear();
      return null;
    }
    return key;
  };
  // Only a live session is extended - activity after the idle limit must not revive it.
  const touch = () => {
    if (getKey() !== null) storage.setItem(TOUCHED, now());
  };
  return {
    setKey(key) {
      storage.setItem(KEY, key);
      storage.setItem(TOUCHED, now());
    },
    getKey,
    touch,
    clear,
  };
}
