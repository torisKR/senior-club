import { Image } from 'expo-image';
import React, { useMemo } from 'react';
import { Image as RNImage, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { TILE_SPRITES } from '@/rpg/rpg-sprites';

import type { MapDef } from '../maps/map-types';
import { mapHeight, mapWidth } from '../maps/tiles';
import { CHUNK_TILES, type PassGrid } from '../movement/motion';
import { BAKED_FLOOR_KEYS, BAKED_FLOORS } from './baked-floor.generated';
import { boundaryEdges, boundaryMaterialAt, type BoundaryEdge, type BoundaryMaterial } from './boundary-edges';
import { chunkLayers, floorChunkSignature, TILE_DP, tileVisualsFor, type TileSpriteKey } from './tile-visuals';

export { TILE_DP } from './tile-visuals';
const EDGE_STROKES: Record<BoundaryMaterial, { width: number; pale: string; dark: string }> = {
  water: { width: 4, pale: '#F8E5B9', dark: '#194854' },
  wall: { width: 6, pale: '#E8CAA2', dark: '#533828' },
  stone: { width: 5, pale: '#D9D8D2', dark: '#49404C' },
  plants: { width: 3, pale: '#D8C981', dark: '#403F21' },
  soil: { width: 4, pale: '#ECCA96', dark: '#643322' },
  obstacle: { width: 3, pale: '#DEC295', dark: '#513A29' },
};
const NO_STROKE = { width: 0, pale: 'transparent', dark: 'transparent' };
const LIGHT_GROUND = new Set<TileSpriteKey>(['path', 'sand', 'flowersYellow', 'flowersPurple']);

// A grid belongs to one map instance. Cache only while that grid remains alive.
const edgeCache = new WeakMap<PassGrid, Map<string, BoundaryEdge[]>>();

function chunkEdges(map: MapDef, grid: PassGrid, cx: number, cy: number): BoundaryEdge[] {
  let chunks = edgeCache.get(grid);
  if (!chunks) {
    chunks = new Map();
    edgeCache.set(grid, chunks);
  }
  const key = `${cx}:${cy}`;
  let edges = chunks.get(key);
  if (!edges) {
    const ground = tileVisualsFor(map);
    edges = boundaryEdges(grid, cx, cy, CHUNK_TILES,
      (x, y) => boundaryMaterialAt(map, x, y),
      (x, y) => LIGHT_GROUND.has(ground[y * grid.width + x].base));
    chunks.set(key, edges);
  }
  return edges;
}

/**
 * 바닥을 아트픽셀에 맞춰 합칠 수 있으면 청크 이미지 한 장과 고해상도 타일로 그립니다.
 * 신규 구역은 기존 반복 바닥을 쓰며, 바람이 바뀌어도 정적 그림은 다시 만들지 않습니다.
 */
export const MapChunk = React.memo(function MapChunk({ map, cx, cy, breeze }: { map: MapDef; cx: number; cy: number; breeze: SharedValue<number> | null }) {
  const { dominant, bases, cells } = chunkLayers(map, cx, cy, CHUNK_TILES);
  const originX = cx * CHUNK_TILES;
  const originY = cy * CHUNK_TILES;
  const cols = Math.min(CHUNK_TILES, mapWidth(map) - originX);
  const rows = Math.min(CHUNK_TILES, mapHeight(map) - originY);
  const swaying = useMemo(() => cells.filter((cell) => cell.decor === 'bush' || cell.decor === 'flower'), [cells]);
  const ground = useMemo(() => {
    const entry = BAKED_FLOORS[map.id][`${cx}:${cy}`];
    const baked = entry?.signature === floorChunkSignature(cols, bases) ? entry : null;
    const position = { left: originX * TILE_DP, top: originY * TILE_DP, width: cols * TILE_DP, height: rows * TILE_DP };
    return (
      <>
        {baked ? (
          <Image source={baked.source} contentFit="fill" style={[styles.tile, position]}
            accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            pointerEvents="none" accessibilityIgnoresInvertColors />
        ) : (
          <RNImage source={TILE_SPRITES[dominant]} resizeMode="repeat" style={[styles.tile, position]}
            accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            pointerEvents="none" accessibilityIgnoresInvertColors />
        )}
        {baked
          ? bases.map((base, index) => BAKED_FLOOR_KEYS.has(base) ? null : (
              <StaticTile key={index} sprite={base} x={originX + index % cols} y={originY + Math.floor(index / cols)} />
            ))
          : cells.map(({ base, x, y }) => base ? <StaticTile key={`${x},${y}`} sprite={base} x={x} y={y} /> : null)}
        {cells.map(({ decor, x, y }) => decor && decor !== 'bush' && decor !== 'flower'
          ? <StaticTile key={`${x},${y}`} sprite={decor} x={x} y={y} /> : null)}
      </>
    );
  }, [map.id, cx, cy, bases, cells, dominant, originX, originY, cols, rows]);
  return (
    <>
      {ground}
      {swaying.length ? <BreezeDecor cells={swaying} cx={cx} cy={cy} cols={cols} rows={rows} breeze={breeze} /> : null}
    </>
  );
});

function StaticTile({ sprite, x, y }: { sprite: TileSpriteKey; x: number; y: number }) {
  return <Image source={TILE_SPRITES[sprite]} style={[styles.tile, { left: x * TILE_DP, top: y * TILE_DP }]}
    contentFit="fill" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    pointerEvents="none" accessibilityIgnoresInvertColors />;
}

/** 조명이 밤으로 바뀌어도 막힌 위치와 통과할 수 있는 틈을 또렷하게 남깁니다. */
export const MapBoundaryChunk = React.memo(function MapBoundaryChunk({ map, grid, cx, cy }: {
  map: MapDef; grid: PassGrid; cx: number; cy: number;
}) {
  return chunkEdges(map, grid, cx, cy).map((edge) => {
    const tone = edge.onLightGround ? 'dark' : 'pale';
    const top = edge.top ? EDGE_STROKES[edge.top] : NO_STROKE;
    const bottom = edge.bottom ? EDGE_STROKES[edge.bottom] : NO_STROKE;
    const left = edge.left ? EDGE_STROKES[edge.left] : NO_STROKE;
    const right = edge.right ? EDGE_STROKES[edge.right] : NO_STROKE;
    return (
      <View key={`edge-${edge.x}-${edge.y}`} pointerEvents="none" accessible={false}
        importantForAccessibility="no" style={[styles.edge, {
          left: edge.x * TILE_DP, top: edge.y * TILE_DP, width: edge.length * TILE_DP, height: edge.height * TILE_DP,
          borderTopWidth: top.width, borderBottomWidth: bottom.width,
          borderLeftWidth: left.width, borderRightWidth: right.width,
          borderTopColor: top[tone], borderBottomColor: bottom[tone],
          borderLeftColor: left[tone], borderRightColor: right[tone],
        }]} />
    );
  });
});

function BreezeDecor({ cells, cx, cy, cols, rows, breeze }: {
  cells: ReturnType<typeof chunkLayers>['cells']; cx: number; cy: number; cols: number; rows: number; breeze: SharedValue<number> | null;
}) {
  const breezeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: breeze?.get() ?? 0 }] }));
  return <Animated.View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.breezeLayer, {
    left: cx * CHUNK_TILES * TILE_DP, top: cy * CHUNK_TILES * TILE_DP,
    width: cols * TILE_DP, height: rows * TILE_DP,
  }, breezeStyle]}>
    {cells.map((cell) => (
      <Image key={`breeze-${cell.x}-${cell.y}`} source={TILE_SPRITES[cell.decor!]} style={[styles.tile, {
        left: (cell.x - cx * CHUNK_TILES) * TILE_DP, top: (cell.y - cy * CHUNK_TILES) * TILE_DP,
      }]} contentFit="fill" accessibilityIgnoresInvertColors />
    ))}
  </Animated.View>;
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', width: TILE_DP, height: TILE_DP },
  breezeLayer: { position: 'absolute' },
  edge: { position: 'absolute' },
});
