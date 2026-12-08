import type { TilePoint } from './walking-route';

/** 글자 → 미니맵 색. 같은 색이 이어지면 한 덩어리로 그려 View 수를 줄입니다. */
const COLORS: Record<string, string> = {
  '.': '#5E9C4E', B: '#8A5A2B', '=': '#D9B98A', d: '#E8D3A0', '~': '#3B7BB5', K: '#8A5A2B', S: '#A7ADB2',
  f: '#2F5A33', y: '#C9CE5A', v: '#9C88C9', P: '#1F3F25', C: '#D98FB0', u: '#2A5A2E', o: '#7E8487',
  '*': '#D98FB0', '#': '#8C8C8C', L: '#8C8C8C', F: '#6B4426', b: '#8A5A2B', W: '#7FB3D5', T: '#8A5A2B',
  w: '#8A5A2B', g: '#8A5A2B',
  // 솔숲 산길 · 오일장터
  m: '#B07A45', s: '#A7ADB2', r: '#3F7F86', H: '#8A5A2B', R: '#6B5648', Q: '#7FB3D5', c: '#7E8487', M: '#8A5A2B', A: '#1F3F25',
  p: '#B5A690', Y: '#D9B98A', l: '#C0504D', x: '#8A5A2B', j: '#5A3A2A', n: '#B5A690',
};

export function rowRuns(row: string): { color: string; length: number }[] {
  const runs: { color: string; length: number }[] = [];
  for (const symbol of row) {
    const color = COLORS[symbol] ?? COLORS['.'];
    const last = runs[runs.length - 1];
    if (last && last.color === color) last.length += 1;
    else runs.push({ color, length: 1 });
  }
  return runs;
}



/** 이어진 직선 구간은 한 번만 그립니다. */
export function routeCorners(route: readonly TilePoint[]): TilePoint[] {
  return route.filter((point, index) => {
    const before = route[index - 1];
    const after = route[index + 1];
    return !before || !after || point.x - before.x !== after.x - point.x || point.y - before.y !== after.y - point.y;
  });
}
