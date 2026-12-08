import type { MapDef } from '../maps/map-types';
import { buildPassGrid, mapHeight, mapWidth } from '../maps/tiles';

export interface TilePoint { x: number; y: number }

const STEPS = [
  { dx: 1, dy: 0, label: '동쪽' },
  { dx: 0, dy: 1, label: '남쪽' },
  { dx: -1, dy: 0, label: '서쪽' },
  { dx: 0, dy: -1, label: '북쪽' },
];

export function adjacentTiles({ x, y }: TilePoint): TilePoint[] {
  return STEPS.map(({ dx, dy }) => ({ x: x + dx, y: y + dy }));
}

function walkingDistances(map: MapDef, origins: readonly TilePoint[]): (x: number, y: number) => number {
  const width = mapWidth(map);
  const height = mapHeight(map);
  const passable = buildPassGrid(map);
  const indexOf = (x: number, y: number) =>
    Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height ? y * width + x : -1;
  const distance = new Int32Array(passable.length).fill(-1);
  const queue: number[] = [];
  for (const point of origins) {
    const index = indexOf(point.x, point.y);
    if (passable[index] !== 1 || distance[index] === 0) continue;
    distance[index] = 0;
    queue.push(index);
  }
  for (const index of queue) {
    const x = index % width;
    const y = Math.floor(index / width);
    for (const { dx, dy } of STEPS) {
      const next = indexOf(x + dx, y + dy);
      if (passable[next] !== 1 || distance[next] !== -1) continue;
      distance[next] = distance[index] + 1;
      queue.push(next);
    }
  }
  return (x, y) => {
    const count = distance[indexOf(x, y)];
    return count === undefined || count < 0 ? Infinity : count;
  };
}

/** 한 번 탐색해서 여러 장소가 걸어서 갈 수 있는지 비교합니다. */
export function walkingDistancesFrom(map: MapDef, from: TilePoint): (point: TilePoint) => number {
  const distance = walkingDistances(map, [from]);
  return ({ x, y }) => distance(x, y);
}

/** 한 번 계산한 목적지까지의 거리를 사용해 걸을 때마다 다음 경로만 꺼냅니다. */
export function walkingRoutesTo(map: MapDef, destinations: readonly TilePoint[]): (from: TilePoint) => TilePoint[] {
  const distance = walkingDistances(map, destinations);
  return (from) => {
    let point = from;
    let remaining = distance(point.x, point.y);
    if (!Number.isFinite(remaining)) return [];
    const path = [point];
    while (remaining > 0) {
      const step = STEPS.find(({ dx, dy }) => distance(point.x + dx, point.y + dy) === remaining - 1);
      if (!step) return [];
      point = { x: point.x + step.dx, y: point.y + step.dy };
      path.push(point);
      remaining -= 1;
    }
    return path;
  };
}

export function walkingRoute(map: MapDef, from: TilePoint, to: TilePoint): TilePoint[] {
  return walkingRoutesTo(map, [to])(from);
}

export function walkingDirection(path: readonly TilePoint[], destination = '입구'): string {
  const [first, second] = path;
  if (!first) return '걸어갈 수 있는 길을 찾지 못했어요.';
  if (!second) return `${destination}에 도착했어요.`;
  const step = STEPS.find(({ dx, dy }) => dx === second.x - first.x && dy === second.y - first.y);
  if (!step) return '걸어갈 수 있는 길을 찾지 못했어요.';
  let count = 1;
  while (count + 1 < path.length && path[count + 1].x - path[count].x === step.dx && path[count + 1].y - path[count].y === step.dy) count += 1;
  return `${step.label}으로 ${count}칸 가세요 · 남은 길 ${path.length - 1}칸`;
}
