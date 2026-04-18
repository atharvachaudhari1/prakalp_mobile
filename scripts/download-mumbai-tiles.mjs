/**
 * Downloads raster map tiles for Greater Mumbai into Android assets so the
 * offline WebView map (file:///android_asset/offline_map_bundle/) can show streets.
 *
 * Tiles: OpenTopoMap (https://opentopomap.org) — respect their usage policy;
 * this script is for a one-time modest download (~100–200 tiles, zoom 10–11).
 *
 * Usage (from project root):
 *   node scripts/download-mumbai-tiles.mjs
 *
 * Requires: Node 18+ (fetch). Network access.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const TILES_DIR = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'offline_map_bundle',
  'tiles',
);

/** Greater Mumbai bbox (degrees) */
const BBOX = {
  south: 18.88,
  north: 19.32,
  west: 72.72,
  east: 73.05,
};

/** Zoom levels to cache (10–11 keeps size reasonable; add 12 if you accept ~3× more tiles) */
const ZOOM_LEVELS = [10, 11];

const SUBDOMAINS = ['a', 'b', 'c'];
const DELAY_MS = 280;

function lon2tile(lon, z) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

function lat2tile(lat, z) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z,
  );
}

function tileRangeForBBox(z) {
  const xMin = lon2tile(BBOX.west, z);
  const xMax = lon2tile(BBOX.east, z);
  const yMin = lat2tile(BBOX.north, z);
  const yMax = lat2tile(BBOX.south, z);
  return {
    xMin: Math.min(xMin, xMax),
    xMax: Math.max(xMin, xMax),
    yMin: Math.min(yMin, yMax),
    yMax: Math.max(yMin, yMax),
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function downloadTile(z, x, y, i, total) {
  const host = SUBDOMAINS[(x + y + z) % SUBDOMAINS.length];
  const url = `https://${host}.tile.opentopomap.org/${z}/${x}/${y}.png`;
  const dir = path.join(TILES_DIR, String(z), String(x));
  const filePath = path.join(dir, `${y}.png`);
  if (fs.existsSync(filePath)) {
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'ArkaOfflineMapDownloader/1.0 (+https://github.com/atharvachaudhari1/prakalp_mobile)',
      Accept: 'image/png,image/*;q=0.8',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(filePath, buf);
  process.stdout.write(`\r[${i + 1}/${total}] z${z} ${x}/${y}   `);
}

async function main() {
  const jobs = [];
  for (const z of ZOOM_LEVELS) {
    const { xMin, xMax, yMin, yMax } = tileRangeForBBox(z);
    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) {
        jobs.push({ z, x, y });
      }
    }
  }
  const total = jobs.length;
  console.log(`Mumbai offline tiles → ${TILES_DIR}`);
  console.log(`Zoom ${ZOOM_LEVELS.join(', ')} · ${total} tiles (skips files that already exist)\n`);

  for (let i = 0; i < jobs.length; i++) {
    const { z, x, y } = jobs[i];
    try {
      await downloadTile(z, x, y, i, total);
    } catch (e) {
      console.error(`\nFailed z=${z} x=${x} y=${y}:`, e.message || e);
      process.exitCode = 1;
      return;
    }
    await sleep(DELAY_MS);
  }
  console.log(`\nDone. Rebuild the Android app: npx react-native run-android`);
}

main();
