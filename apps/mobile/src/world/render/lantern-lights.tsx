import { Image } from 'expo-image';
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import type { MapDef } from '../maps/map-types';
import { isNearVisibleChunks } from '../movement/motion';
import { TILE_DP } from './map-chunk';

const GLOW = require('../../../assets/game/rpg/pixel/world/lantern_glow.png');
const GLOW_SIZE = 2 * TILE_DP;
const MAX_LIGHTS = 8;

type Lantern = { x: number; y: number; centerY: number };
const lanternsByMap = new WeakMap<MapDef, readonly Lantern[]>();

function lanternsFor(map: MapDef): readonly Lantern[] {
  const cached = lanternsByMap.get(map);
  if (cached) return cached;
  const lanterns = map.layout.flatMap((row, y) => [...row].flatMap((symbol, x) => {
    if (symbol === 'L') return [{ x, y, centerY: 0.43 }];
    if (symbol === 'l') return [{ x, y, centerY: 0.52 }];
    return [];
  }));
  lanternsByMap.set(map, lanterns);
  return lanterns;
}

export const LanternLights = React.memo(function LanternLights({ map, chunks, player, opacity }: {
  map: MapDef;
  chunks: readonly { cx: number; cy: number }[];
  player: { x: number; y: number };
  opacity: number;
}) {
  const visible = useMemo(() => lanternsFor(map).filter((lantern) =>
    isNearVisibleChunks(lantern.x, lantern.y, chunks)), [map, chunks]);
  const nearest = useMemo(() => {
    if (visible.length <= MAX_LIGHTS) return visible;
    const distance = ({ x, y }: Lantern) => Math.abs(x - player.x) + Math.abs(y - player.y);
    return [...visible].sort((a, b) => distance(a) - distance(b)).slice(0, MAX_LIGHTS);
  }, [visible, player.x, player.y]);

  return nearest.map(({ x, y, centerY }) => (
    <Image key={`${x},${y}`} source={GLOW} contentFit="fill" pointerEvents="none" accessible={false}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.glow, { left: (x + 0.5) * TILE_DP - GLOW_SIZE / 2, top: (y + centerY) * TILE_DP - GLOW_SIZE / 2, opacity }]} />
  ));
});

const styles = StyleSheet.create({
  glow: { position: 'absolute', width: GLOW_SIZE, height: GLOW_SIZE },
});
