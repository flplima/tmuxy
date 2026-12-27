#!/usr/bin/env node
/**
 * Fetch the v86 guest's kernel and BIOS into the gitignored `v86-assets/` dir,
 * served same-origin by Storybook (.storybook staticDirs):
 * `npm run fetch:v86-image -w tmuxy-ui`. The upstream image host blocks
 * cross-site browser fetches by Referer; a server-side fetch sends none.
 */
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'v86-assets');

// kernel: buildroot busybox bzImage (boots to a serial shell, ~5 MB).
// bios: committed in the v86 repo (the npm package omits them).
const ASSETS = [
  { name: 'buildroot-bzimage.bin', url: 'https://i.copy.sh/buildroot-bzimage.bin' },
  {
    name: 'seabios.bin',
    url: 'https://raw.githubusercontent.com/copy/v86/master/bios/seabios.bin',
  },
  {
    name: 'vgabios.bin',
    url: 'https://raw.githubusercontent.com/copy/v86/master/bios/vgabios.bin',
  },
];

/** How often a download is tried, and the wait before the second try, doubled for each one after. */
const TRIES = 5;
const FIRST_WAIT_MS = 2000;

/**
 * The bytes at `url`. A host that answers 5xx or 429, or drops the
 * connection, is asked again: one 503 from a host that is not ours failed
 * the whole probe job. Any other answer is final.
 */
async function download(url) {
  let why = '';
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    if (attempt > 1) {
      const wait = FIRST_WAIT_MS * 2 ** (attempt - 2);
      process.stdout.write(`${why}, again in ${wait / 1000}s … `);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    try {
      const res = await fetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      why = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (error) {
      why = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`${url} → ${why}`);
}

async function exists(p) {
  try {
    return (await stat(p)).size > 0;
  } catch {
    return false;
  }
}

await mkdir(OUT, { recursive: true });
for (const { name, url } of ASSETS) {
  const dest = join(OUT, name);
  if (await exists(dest)) {
    console.log(`✓ ${name} (already present)`);
    continue;
  }
  process.stdout.write(`↓ ${name} … `);
  await writeFile(dest, await download(url));
  console.log('done');
}
console.log(`\nv86 assets ready in ${OUT}`);
