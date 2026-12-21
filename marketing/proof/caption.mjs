#!/usr/bin/env node
/**
 * Captions under the take, then an mp4 and a GIF. The take is not cut or
 * sped up.
 *
 *   node marketing/proof/caption.mjs <out-dir>   # the folder record.sh wrote to
 *
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH names the browser that draws the text.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const out = process.argv[2];
if (!out) throw new Error('usage: caption.mjs <out-dir>');
const file = (name) => path.join(out, name);

const marks = Object.fromEntries(
  fs
    .readFileSync(file('marks.txt'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => line.split(' ')),
);
const CAPTIONS = [
  ['A server and a long job, running in tmuxy', 0, marks.quit],
  ['Quit tmuxy', marks.quit, marks.attach],
  ['Attach from any terminal', marks.attach, marks.attached],
  ['Same panes. Nothing stopped.', marks.attached, 999],
];

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 64 } });
for (const [i, [text]] of CAPTIONS.entries()) {
  await page.setContent(
    `<body style="margin:0;height:64px;display:grid;place-items:center;background:#101014;color:#fff;font:600 26px 'JetBrains Mono',monospace">${text}`,
  );
  await page.screenshot({ path: file(`caption-${i}.png`) });
}
await browser.close();

const chain = CAPTIONS.map(
  ([, from, to], i) =>
    `[v${i}][${i + 1}]overlay=0:H-64:enable='gte(t,${from})*lt(t,${to})'[v${i + 1}]`,
);
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
ffmpeg(
  ...['-i', file('take.mkv')],
  ...CAPTIONS.flatMap((_, i) => ['-i', file(`caption-${i}.png`)]),
  ...['-filter_complex', ['[0]pad=iw:ih+64[v0]', ...chain].join(';')],
  ...['-map', `[v${CAPTIONS.length}]`, '-c:v', 'libx264', '-crf', '18'],
  ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', file('proof.mp4')],
);
ffmpeg(
  ...['-i', file('proof.mp4'), '-vf'],
  'fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];' +
    '[b][p]paletteuse=dither=none:diff_mode=rectangle',
  file('proof.gif'),
);
for (const name of ['proof.mp4', 'proof.gif']) {
  console.log(`${file(name)}  ${Math.round(fs.statSync(file(name)).size / 1024)} KB`);
}
