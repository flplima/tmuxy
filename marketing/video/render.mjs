#!/usr/bin/env node
/**
 * Render the film to an mp4, frame by frame, so every run gives the same
 * video however slow the machine is.
 *
 *   node render.mjs [--out film.mp4] [--size 1280x720] [--fps 60]
 *   node render.mjs --at 6,14,23 --out stills    # single frames, as jpgs
 *   node render.mjs --serve                      # play it in your browser
 *
 * Needs ffmpeg and a Chrome (PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH).
 */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { CLIPS, DURATION } from './src/timeline.js';

const { values: opt } = parseArgs({
  options: {
    out: { type: 'string', default: 'film.mp4' },
    size: { type: 'string', default: '1280x720' },
    fps: { type: 'string', default: '60' },
    at: { type: 'string' },
    serve: { type: 'boolean', default: false },
  },
});
const [width, height] = opt.size.split('x').map(Number);
const fps = Number(opt.fps);
const CLIP_FPS = 30;

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
};

/** Unpack the clips into frames/, so any moment of one can be asked for. */
function unpackClips() {
  const frames = path.join(ROOT, 'frames');
  const counts = {};
  fs.rmSync(frames, { recursive: true, force: true });
  for (const name of CLIPS) {
    const dir = path.join(frames, name);
    fs.mkdirSync(dir, { recursive: true });
    const clip = path.join(ROOT, 'clips', `${name}.mp4`);
    const { status } = spawnSync(
      'ffmpeg',
      ['-v', 'error', '-i', clip, '-vf', `fps=${CLIP_FPS}`, '-q:v', '2', path.join(dir, '%d.jpg')],
      { stdio: 'inherit' },
    );
    if (status !== 0) throw new Error(`could not read ${clip}`);
    counts[name] = fs.readdirSync(dir).length;
  }
  fs.writeFileSync(path.join(frames, 'index.json'), JSON.stringify({ fps: CLIP_FPS, counts }));
}
unpackClips();

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = path.join(ROOT, pathname === '/' ? 'index.html' : path.normalize(pathname));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
server.listen(opt.serve ? 8123 : 0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/?w=${width}&h=${height}`;

async function render() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage();
  page.on('pageerror', (error) => {
    console.error(error);
    process.exit(1);
  });
  await page.goto(`${base}&still`);
  await page.waitForFunction(() => window.ready);
  const frame = async (t) => Buffer.from(await page.evaluate((s) => window.frame(s), t), 'base64');

  if (opt.at) {
    fs.mkdirSync(opt.out, { recursive: true });
    for (const t of opt.at.split(',')) {
      fs.writeFileSync(path.join(opt.out, `${t.padStart(4, '0')}.jpg`), await frame(Number(t)));
    }
  } else {
    const ffmpeg = spawn(
      'ffmpeg',
      `-v error -y -f image2pipe -c:v mjpeg -framerate ${fps} -i - -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart`
        .split(' ')
        .concat(opt.out),
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    for (let i = 0; i < DURATION * fps; i++) {
      if (!ffmpeg.stdin.write(await frame(i / fps))) await once(ffmpeg.stdin, 'drain');
    }
    ffmpeg.stdin.end();
    const [code] = await once(ffmpeg, 'close');
    if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  }
  await browser.close();
  server.close();
}

if (opt.serve) console.log(`playing at ${base}`);
else await render();
