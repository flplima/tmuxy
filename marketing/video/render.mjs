#!/usr/bin/env node
/**
 * Render a film of films/ to an mp4, frame by frame, so every run gives the
 * same video however slow the machine is.
 *
 *   node render.mjs [--film film] [--out film.mp4] [--size 1280x720] [--fps 60]
 *   node render.mjs --film mouse --gif mouse.gif   # the mp4, then a GIF of it
 *   node render.mjs --film mouse --flat --gif m.gif # the laptop's clips, no 3D
 *   node render.mjs --at 6,14,23 --out stills      # single frames, as jpgs
 *   node render.mjs --serve                        # play it in your browser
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
import { loadFilm } from './src/timeline.js';

const { values: opt } = parseArgs({
  options: {
    film: { type: 'string', default: 'film' },
    out: { type: 'string' },
    gif: { type: 'string' },
    'gif-width': { type: 'string', default: '640' },
    size: { type: 'string', default: '1280x720' },
    fps: { type: 'string', default: '60' },
    at: { type: 'string' },
    serve: { type: 'boolean', default: false },
    flat: { type: 'boolean', default: false },
  },
});
const film = await loadFilm(opt.film);
const out = opt.out ?? `${opt.film}.mp4`;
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
  for (const name of film.CLIPS) {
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
if (!opt.flat) unpackClips();

/**
 * The film's laptop clips cut straight from the recordings, at the film's
 * times and speeds: the plain screencast, with no 3D and no captions.
 */
function flat() {
  const cuts = film.LAPTOP_CLIPS;
  const inputs = [];
  const parts = cuts.map(([from, clip, start, speed], i) => {
    const length = ((cuts[i + 1]?.[0] ?? film.DURATION) - from) * speed;
    inputs.push('-i', path.join(ROOT, 'clips', `${clip}.mp4`));
    return (
      `[${i}]tpad=stop_mode=clone:stop_duration=${length},` +
      `trim=start=${start}:duration=${length},setpts=(PTS-STARTPTS)/${speed},` +
      `fps=${CLIP_FPS},scale=1280:800:flags=lanczos,setsar=1[p${i}]`
    );
  });
  const joined = cuts.map((_, i) => `[p${i}]`).join('');
  ffmpeg([
    ...inputs,
    '-filter_complex',
    `${parts.join(';')};${joined}concat=n=${cuts.length}:v=1`,
    ...'-c:v libx264 -crf 18 -pix_fmt yuv420p'.split(' '),
    film.LOOP ? `${out}.once.mp4` : out,
  ]);
  if (film.LOOP) loop(`${out}.once.mp4`, out);
  if (opt.gif) gif(out, opt.gif);
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = path.join(ROOT, pathname === '/' ? 'index.html' : path.normalize(pathname));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
server.listen(opt.serve ? 8123 : 0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/?film=${opt.film}&w=${width}&h=${height}`;

function ffmpeg(args) {
  const { status } = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
  if (status !== 0) throw new Error(`ffmpeg failed on ${args.at(-1)}`);
}

/**
 * Dissolve the end of the film into its start. It then begins `LOOP` seconds
 * in and ends on that same frame, so played in a loop it never jumps.
 */
function loop(once, looped) {
  const fade = film.LOOP;
  const body = film.DURATION - fade;
  ffmpeg([
    '-i',
    once,
    '-filter_complex',
    `[0]split[a][b];[a]trim=start=${fade},setpts=PTS-STARTPTS[body];` +
      `[b]trim=end=${fade},setpts=PTS-STARTPTS[head];` +
      `[body][head]xfade=transition=fade:duration=${fade}:offset=${body - fade}`,
    ...'-c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart'.split(' '),
    looped,
  ]);
  fs.rmSync(once);
}

/** A GIF of the mp4, with one palette for the whole of it. */
function gif(mp4, out) {
  ffmpeg([
    '-i',
    mp4,
    '-vf',
    `fps=${film.GIF.fps},scale=${opt['gif-width']}:-1:flags=lanczos,split[a][b];` +
      `[a]palettegen=stats_mode=diff:max_colors=${film.GIF.colors}[p];` +
      '[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    '-loop',
    '0',
    out,
  ]);
}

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
    fs.mkdirSync(out, { recursive: true });
    for (const t of opt.at.split(',')) {
      fs.writeFileSync(path.join(out, `${t.padStart(4, '0')}.jpg`), await frame(Number(t)));
    }
  } else {
    const ffmpeg = spawn(
      'ffmpeg',
      `-v error -y -f image2pipe -c:v mjpeg -framerate ${fps} -i - -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart`
        .split(' ')
        .concat(film.LOOP ? `${out}.once.mp4` : out),
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    for (let i = 0; i < film.DURATION * fps; i++) {
      if (!ffmpeg.stdin.write(await frame(i / fps))) await once(ffmpeg.stdin, 'drain');
    }
    ffmpeg.stdin.end();
    const [code] = await once(ffmpeg, 'close');
    if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
    if (film.LOOP) loop(`${out}.once.mp4`, out);
    if (opt.gif) gif(out, opt.gif);
  }
  await browser.close();
  server.close();
}

if (opt.flat) {
  flat();
  server.close();
} else if (opt.serve) console.log(`playing at ${base}`);
else await render();
