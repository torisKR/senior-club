import { storage } from '@/utils/storage';

const KEY = 'senior_club_observer_pending_v1';

/** Store entitlements are independent. Persist only a retry flag, never a receipt. */
export function createObserverSync(sync: () => Promise<void>) {
  let pending = false;
  let running: Promise<void> | undefined;
  let revision = 0;
  function mark(value: boolean) {
    pending = value;
    try {
      if (value) storage.set(KEY, true);
      else storage.remove(KEY);
    } catch {
      // Retry in this session even when local persistence is unavailable.
    }
  }
  async function drain() {
    try {
      while (pending) {
        const started = revision;
        await sync();
        // A different purchase may have settled during this request.
        if (started === revision) mark(false);
      }
    } finally {
      running = undefined;
    }
  }
  function retry() {
    if (running) return running;
    if (!pending) {
      try { pending = storage.get<boolean>(KEY, false) === true; }
      catch { return Promise.resolve(); }
    }
    if (!pending) return Promise.resolve();
    running = drain();
    return running;
  }
  return {
    retry,
    request() {
      revision++;
      mark(true);
      return retry();
    },
  };
}
