import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { useArcade } from '@/arcade/arcade-store';
import { playSfx } from '@/audio/sound-manager';

import { rollFish, type FishId, type FishingWater } from '../life';
import { castLine, createFishing, setHook, tickFishing, type FishingState, type Point } from './fishing';

const TICK_MS = 50;
/** 화면이 잠깐 버벅여도 그 시간만큼 한꺼번에 흐르지 않게 합니다. */
const MAX_TICK_MS = 250;

export interface CatchResult { saved: boolean; isNew: boolean }

interface FishingGameOptions {
  /** 마을 화면이 가려지거나 앱이 뒤로 가면 false — 그동안 낚시 시간이 흐르지 않습니다. */
  active: boolean;
  water: FishingWater;
  simple: boolean;
  onLand: (fishId: FishId) => CatchResult;
  onUnsuccessful?: () => boolean;
  onNotice: (text: string) => void;
}

/** 낚시 한 판의 진행: 시간 흐름, 입력, 소리·진동 신호, 낚은 물고기 저장. */
export function useFishingGame({ active, water, simple, onLand, onUnsuccessful, onNotice }: FishingGameOptions) {
  const { state: arcade, triggerHaptic } = useArcade();
  const [game, setGame] = useState<FishingState>(createFishing);
  const [result, setResult] = useState<CatchResult | null>(null);
  const [holding, setHolding] = useState(false);
  const gameRef = useRef(game);
  const holdingRef = useRef(false);
  const resultRef = useRef<CatchResult | null>(null);

  const hold = (on: boolean) => {
    const next = on && active && gameRef.current.phase === 'reel';
    holdingRef.current = next;
    setHolding(next);
  };
  const saveCatch = (id: FishId) => {
    if (resultRef.current?.saved) return;
    const stored = onLand(id);
    resultRef.current = stored;
    setResult(stored);
  };
  const saveUnsuccessful = () => {
    if (!onUnsuccessful || resultRef.current?.saved) return;
    const stored = { saved: onUnsuccessful(), isNew: false };
    resultRef.current = stored;
    setResult(stored);
  };
  const signal = () => {
    playSfx('chime', arcade.soundEnabled);
    triggerHaptic('medium');
  };
  const commit = (next: FishingState) => {
    const prev = gameRef.current;
    if (next === prev) return;
    gameRef.current = next;
    setGame(next);
    if (prev.phase === 'wait' && next.phase === 'bite') signal();
    if (prev.phase === 'reel' && next.phase === 'reel' && prev.struggleLeftMs === 0 && next.struggleLeftMs > 0) signal();
    if (prev.phase !== 'done' && next.phase === 'done') {
      hold(false);
      if (next.fishId) saveCatch(next.fishId);
      else saveUnsuccessful();
    }
  };

  const onTick = useEffectEvent((dtMs: number) => {
    if (active) commit(tickFishing(gameRef.current, dtMs, holdingRef.current, water, simple));
  });
  const ticking = game.phase !== 'done' && (game.phase !== 'aim' || !simple);
  useEffect(() => {
    if (!active) {
      holdingRef.current = false;
      const reset = setTimeout(() => setHolding(false), 0);
      return () => clearTimeout(reset);
    }
    if (!ticking) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      onTick(Math.min(Math.max(0, now - last), MAX_TICK_MS));
      last = now;
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [active, ticking]);

  return {
    game,
    result,
    holding: active && holding,
    hold,
    cast: (spot: Point) => {
      if (!active || gameRef.current.phase !== 'aim') return;
      playSfx('tileMatch', arcade.soundEnabled);
      commit(castLine(gameRef.current, spot, Math.random(), water, simple));
    },
    pull: () => {
      const current = gameRef.current;
      if (!active) return;
      if (current.phase === 'wait') onNotice('아직이에요. 찌가 쏙 들어갈 때 당겨 주세요.');
      if (current.phase === 'bite') commit(setHook(current, rollFish(Math.random(), water).id, simple, water));
    },
    /** 저장이 막혔던 물고기를 다시 담습니다. */
    keep: () => {
      const current = gameRef.current;
      if (!active || current.phase !== 'done') return;
      if (current.fishId) saveCatch(current.fishId);
      else saveUnsuccessful();
    },
    again: () => {
      const current = gameRef.current;
      if (!active || current.phase !== 'done' || ((current.fishId || onUnsuccessful) && !resultRef.current?.saved)) return;
      resultRef.current = null;
      setResult(null);
      commit(createFishing());
    },
  };
}
