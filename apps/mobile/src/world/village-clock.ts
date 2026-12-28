const PHASE_MS = 600_000;
const labels = ['아침', '점심', '저녁'] as const;

export function villageEpoch(now: number, store: { read(): unknown; write(epoch: number): void }) {
  try {
    const saved = store.read();
    if (typeof saved === 'number' && Number.isSafeInteger(saved) && saved > 0) return saved;
    store.write(now);
  } catch {
    // A read-only save still gets a clock for this visit.
  }
  return now;
}

/** Only visual time is accelerated. Garden timers and daily rewards keep wall time. */
export function villageTime(now: number, epoch: number) {
  const elapsed = Math.max(0, now - epoch) % (3 * PHASE_MS);
  const phase = Math.floor(elapsed / PHASE_MS);
  const progress = (elapsed % PHASE_MS) / PHASE_MS;
  // Sunrise to noon, noon to dusk, then dusk through the night to sunrise.
  const hour = (6 + phase * 6 + progress * (phase === 2 ? 12 : 6)) % 24;
  return { label: labels[phase], phase, progress, hour };
}
