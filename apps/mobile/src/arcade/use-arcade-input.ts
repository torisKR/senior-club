import { useEffect, useState } from 'react';

import { storage } from '@/utils/storage';
import { useScreenReaderEnabled } from './park-golf-controls';

export type ArcadeInput = 'drag' | 'button';

function readInput(key: string): ArcadeInput | null {
  try {
    const saved = storage.get<unknown>(key, null);
    return saved === 'drag' || saved === 'button' ? saved : null;
  } catch {
    return null;
  }
}

export function useArcadeInput(game: 'parkgolf' | 'alkkagi') {
  const key = `senior_club_${game}_input_v1`;
  const screenReader = useScreenReaderEnabled();
  const [choice, setChoice] = useState(() => readInput(key));
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => storage.subscribe(key, () => {
    setChoice(readInput(key));
    setSaveFailed(false);
  }), [key]);
  const choose = (next: ArcadeInput) => {
    setChoice(next);
    try {
      storage.set(key, next);
      setSaveFailed(false);
    } catch {
      // The current session can still use the selected controls.
      setSaveFailed(true);
    }
  };
  return { mode: choice ?? (screenReader ? 'button' : 'drag'), choose, saveFailed, screenReader };
}
