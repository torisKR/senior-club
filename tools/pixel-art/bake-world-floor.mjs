#!/usr/bin/env node
/** 바닥의 아트픽셀을 2배로 합성합니다. 고해상도 타일과 장식은 앱에서 그립니다. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { PNG } from 'pngjs';
import { ART_SCALE, ROOT } from './pixelize.mjs';

const mobile = path.join(ROOT, 'apps/mobile');
const src = path.join(mobile, 'src');
const render = path.join(src, 'world/render');
const output = path.join(mobile, 'assets/game/rpg/pixel/floor');
const check = process.argv.includes('--check');
const MIN_BAKED_TILES = 2;

// 맵·충돌·타일 규칙을 앱과 공유합니다.
const { outputFiles } = await build({
  stdin: {
    contents: [
      "export { MAPS } from './world/maps';",
      "export { mapWidth, mapHeight } from './world/maps/tiles';",
      "export { CHUNK_TILES } from './world/movement/motion';",
      "export { chunkLayers, floorChunkSignature, TILE_DP } from './world/render/tile-visuals';",
    ].join('\n'),
    resolveDir: src,
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  tsconfig: path.join(mobile, 'tsconfig.json'),
});
const { MAPS, mapWidth, mapHeight, CHUNK_TILES, chunkLayers, floorChunkSignature, TILE_DP: TILE } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);
const BAKED_SCALE = 2;
const BAKED_TILE = TILE * BAKED_SCALE;

const spritesFile = path.join(src, 'rpg/rpg-sprites.ts');
const spriteBlock = fs.readFileSync(spritesFile, 'utf8').split('export const TILE_SPRITES = {')[1].split('} as const')[0];
const spritePaths = new Map([...spriteBlock.matchAll(/(\w+): require\('([^']+)'\)/g)]
  .map(([, key, file]) => [key, path.resolve(path.dirname(spritesFile), file)]));

/** 균일한 ART_SCALE 블록만 줄입니다. 안 맞는 원본은 앱에서 해당 칸 크기로 그대로 그립니다. */
function prepareTile(key) {
  const sourcePath = spritePaths.get(key);
  if (!sourcePath) throw new Error(`TILE_SPRITES에 ${key}가 없습니다.`);
  const { width, height, data } = PNG.sync.read(fs.readFileSync(sourcePath));
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (data[alpha] !== 255) return { opaque: false, image: null };
  }
  const expected = TILE * ART_SCALE;
  if (width !== expected || height !== expected) return { opaque: true, image: null };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const originX = x - x % ART_SCALE;
      const originY = y - y % ART_SCALE;
      const color = data.readUInt32LE((originY * width + originX) * 4);
      if (data.readUInt32LE((y * width + x) * 4) !== color) return { opaque: true, image: null };
    }
  }
  const result = new PNG({ width: BAKED_TILE, height: BAKED_TILE });
  for (let y = 0; y < BAKED_TILE; y += 1) {
    for (let x = 0; x < BAKED_TILE; x += 1) {
      const origin = (Math.floor(y / BAKED_SCALE) * width + Math.floor(x / BAKED_SCALE)) * ART_SCALE * 4;
      result.data.writeUInt32LE(data.readUInt32LE(origin), (y * BAKED_TILE + x) * 4);
    }
  }
  return { opaque: true, image: result };
}

const images = new Map();
const bakedTiles = new Map();
const manifest = new Map();
const counts = [];
for (const map of Object.values(MAPS)) {
  const width = mapWidth(map);
  const height = mapHeight(map);
  const chunks = new Map();
  let before = 0;
  let after = 0;
  for (let top = 0; top < height; top += CHUNK_TILES) {
    for (let left = 0; left < width; left += CHUNK_TILES) {
      const cx = left / CHUNK_TILES;
      const cy = top / CHUNK_TILES;
      const cols = Math.min(CHUNK_TILES, width - left);
      const rows = Math.min(CHUNK_TILES, height - top);
      const { bases, cells } = chunkLayers(map, cx, cy, CHUNK_TILES);
      const previousImageCount = 1 + cells.filter(({ base }) => base !== null).length;
      before += previousImageCount;
      for (const key of bases) {
        if (!bakedTiles.has(key)) bakedTiles.set(key, prepareTile(key));
      }
      const covered = bases.filter((key) => bakedTiles.get(key).image).length;
      const bakedImageCount = 1 + bases.length - covered;
      if (covered < MIN_BAKED_TILES || bakedImageCount > previousImageCount || bases.some((key) => !bakedTiles.get(key).opaque)) {
        after += previousImageCount;
        continue;
      }

      after += bakedImageCount;
      const png = new PNG({ width: cols * BAKED_TILE, height: rows * BAKED_TILE });
      png.data.fill(0);
      bases.forEach((key, index) => {
        const { image: tile } = bakedTiles.get(key);
        if (tile) PNG.bitblt(tile, png, 0, 0, BAKED_TILE, BAKED_TILE, index % cols * BAKED_TILE, Math.floor(index / cols) * BAKED_TILE);
      });
      // 위치마다 반복되는 픽셀을 압축할 때 행 필터와 RLE를 쓰지 않는 편이 작습니다.
      const content = PNG.sync.write(png, { colorType: covered === bases.length ? 2 : 6, filterType: 0, deflateStrategy: 0 });
      const hash = createHash('sha256').update(content).digest('hex').slice(0, 16);
      const file = `floor-${hash}.png`;
      images.set(file, content);
      chunks.set(`${cx}:${cy}`, { file, signature: floorChunkSignature(cols, bases) });
    }
  }
  counts.push(`${map.id} ${before} → ${after}`);
  manifest.set(map.id, chunks);
}

const supported = [...bakedTiles.entries()].filter(([, tile]) => tile.image).map(([key]) => key).sort();
const lines = [
  '// Generated by node tools/pixel-art/bake-world-floor.mjs',
  "import type { MapId } from '../maps/map-types';",
  "import type { TileSpriteKey } from './tile-visuals';",
  '',
  `export const BAKED_FLOOR_KEYS: ReadonlySet<TileSpriteKey> = new Set(${JSON.stringify(supported)});`,
  '',
  'export const BAKED_FLOORS: Record<MapId, Record<string, { source: number; signature: string }>> = {',
];
for (const [mapId, chunks] of manifest) {
  lines.push(`  ${mapId}: {`);
  for (const [key, { file, signature }] of chunks) {
    lines.push(`    '${key}': { source: require('../../../assets/game/rpg/pixel/floor/${file}'), signature: '${signature}' },`);
  }
  lines.push('  },');
}
lines.push('};', '');

function writeOrCheck(file, content) {
  let existing;
  try {
    existing = fs.readFileSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (existing?.equals(content)) return;
  if (check) throw new Error(`바닥 합성을 다시 실행하세요: ${path.relative(ROOT, file)}`);
  // Publish the finished file in one rename and never write through a destination symlink.
  const staging = fs.mkdtempSync(path.join(path.dirname(file), '.floor-bake-'));
  try {
    const staged = path.join(staging, 'asset');
    fs.writeFileSync(staged, content, { flag: 'wx' });
    fs.renameSync(staged, file);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

if (!check) fs.mkdirSync(output, { recursive: true });
for (const [file, content] of images) writeOrCheck(path.join(output, file), content);
writeOrCheck(path.join(render, 'baked-floor.generated.ts'), Buffer.from(lines.join('\n')));
for (const file of fs.readdirSync(output)) {
  if (!/^floor-[a-f0-9]{16}\.png$/.test(file) || images.has(file)) continue;
  if (check) throw new Error(`이전 바닥 에셋이 남아 있습니다: ${file}`);
  fs.unlinkSync(path.join(output, file));
}
const size = [...images.values()].reduce((sum, asset) => sum + asset.length, 0);
console.log(`${images.size}개 PNG · ${(size / 1024).toFixed(0)} KiB · 지도 전체 바닥 이미지 수 ${counts.join(', ')}`);
