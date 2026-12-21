// Draws one frame of the film: the 3D scene, then captions and the title over
// it. render.mjs asks for frames one by one; opened in a browser, it plays.
import { buildScene } from './scene.js';
import { CAPTIONS, DURATION, TITLE } from './timeline.js';

const query = new URLSearchParams(location.search);
const width = Number(query.get('w') ?? 1280);
const height = Number(query.get('h') ?? 720);
const GREEN = '#00cd00';

const film = document.querySelector('canvas');
film.width = width;
film.height = height;
const ctx = film.getContext('2d');
const gl = document.createElement('canvas');
const drawScene = await buildScene(gl, width, height);

const clamp = (x) => Math.min(1, Math.max(0, x));
const fade = (t, from, to) => clamp((t - from) / 0.35) * clamp((to - t) / 0.35);

function text(string, x, y, size, color, weight = 600) {
  ctx.font = `${weight} ${size}px "JetBrains Mono", monospace`;
  ctx.fillStyle = color;
  ctx.fillText(string, x, y);
}

function drawFrame(t) {
  drawScene(t);
  ctx.globalAlpha = 1;
  ctx.drawImage(gl, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const unit = height / 720;

  const caption = CAPTIONS.find(([from, to]) => t >= from && t <= to);
  if (caption) {
    const [from, to, words] = caption;
    ctx.globalAlpha = fade(t, from, to);
    const shade = ctx.createLinearGradient(0, height - 150 * unit, 0, height);
    shade.addColorStop(0, 'rgba(8,9,10,0)');
    shade.addColorStop(0.6, 'rgba(8,9,10,0.9)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, height - 150 * unit, width, 150 * unit);
    text(words, width / 2, height - 48 * unit, 30 * unit, '#ffffff');
  }

  if (t >= TITLE.from) {
    ctx.globalAlpha = clamp((t - TITLE.from) / 0.6);
    text(TITLE.name, width / 2, 92 * unit, 76 * unit, GREEN, 700);
    text(TITLE.tagline, width / 2, 158 * unit, 24 * unit, '#ffffff');
    text(TITLE.link, width / 2, height - 48 * unit, 30 * unit, GREEN);
  }
}

await Promise.all([600, 700].map((w) => document.fonts.load(`${w} 30px "JetBrains Mono"`)));

window.frame = (t) => {
  drawFrame(t);
  return film.toDataURL('image/jpeg', 0.95).split(',')[1];
};
window.ready = true;

if (!query.has('still')) {
  const started = performance.now();
  requestAnimationFrame(function play(now) {
    drawFrame(((now - started) / 1000) % DURATION);
    requestAnimationFrame(play);
  });
}
