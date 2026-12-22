// Draws one frame of the film: the 3D scene, then captions and the title over
// it. render.mjs asks for frames one by one; opened in a browser, it plays.
import { buildScene } from './scene.js';
import { loadFilm } from './timeline.js';

const query = new URLSearchParams(location.search);
const width = Number(query.get('w') ?? 1280);
const height = Number(query.get('h') ?? 720);
const film = await loadFilm(query.get('film') ?? 'film');
const { CAPTIONS, DURATION, TAPS, TITLE } = film;
const GREEN = '#00cd00';

const canvas = document.querySelector('canvas');
canvas.width = width;
canvas.height = height;
const ctx = canvas.getContext('2d');
const gl = document.createElement('canvas');
const { draw, project } = await buildScene(gl, width, height, film);

const unit = height / 720;
const clamp = (x) => Math.min(1, Math.max(0, x));
const settle = (x) => 1 - (1 - clamp(x)) ** 4;

function text(string, x, y, size, color, weight = 700) {
  ctx.font = `${weight} ${size * unit}px "JetBrains Mono", monospace`;
  ctx.fillStyle = color;
  string.split('\n').forEach((line, i) => ctx.fillText(line, x, y + i * size * 1.25 * unit));
}

/** A ring that opens where a click or a tap lands. */
function drawTaps(t) {
  for (const [time, on, x, y] of TAPS) {
    const age = (t - time + 0.12) / 0.55;
    if (age < 0 || age > 1) continue;
    const [px, py] = project(on, x, y);
    ctx.globalAlpha = 1 - age ** 2;
    ctx.lineWidth = 5 * unit;
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, (12 + 44 * settle(age)) * unit, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawCaption(t) {
  const caption = CAPTIONS.find(([from, to]) => t >= from && t <= to);
  if (!caption) return;
  const [from, to, words, where] = caption;
  const into = settle((t - from) / 0.3);
  ctx.globalAlpha = into * clamp((to - t) / 0.15);
  if (where === 'left') {
    ctx.textAlign = 'left';
    text(words, (110 - 40 * (1 - into)) * unit, height / 2 - 30 * unit, 50, '#ffffff');
    return;
  }
  const top = height - 190 * unit;
  const shade = ctx.createLinearGradient(0, top, 0, height);
  shade.addColorStop(0, 'rgba(8,9,10,0)');
  shade.addColorStop(0.55, 'rgba(8,9,10,0.94)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, top, width, height - top);
  ctx.textAlign = 'center';
  text(words, width / 2, height - (56 - 18 * (1 - into)) * unit, 42, '#ffffff');
}

function drawTitle(t) {
  if (!TITLE) return;
  const into = settle((t - TITLE.from) / 0.5);
  if (into === 0) return;
  ctx.globalAlpha = into;
  ctx.textAlign = 'center';
  text(TITLE.name, width / 2, (120 - 30 * (1 - into)) * unit, 92, GREEN);
  text(TITLE.tagline, width / 2, 200 * unit, 25, '#ffffff', 600);
  text(TITLE.link, width / 2, height - 52 * unit, 36, GREEN);
}

async function drawFrame(t) {
  await draw(t);
  ctx.globalAlpha = 1;
  ctx.drawImage(gl, 0, 0);
  ctx.textBaseline = 'middle';
  drawTaps(t);
  drawCaption(t);
  drawTitle(t);
}

await Promise.all([600, 700].map((w) => document.fonts.load(`${w} 30px "JetBrains Mono"`)));

window.frame = async (t) => {
  await drawFrame(t);
  return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
};
window.ready = true;

if (!query.has('still')) {
  const started = performance.now();
  requestAnimationFrame(async function play(now) {
    await drawFrame(((now - started) / 1000) % DURATION);
    requestAnimationFrame(play);
  });
}
