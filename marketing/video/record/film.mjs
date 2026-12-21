/** Drives the web app and records it, frame by frame, at twice its size. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/opt/node/')('playwright');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const browser = await chromium.launch({
  executablePath: '/opt/google/chrome/chrome',
  args: ['--no-sandbox'],
});

async function open(options) {
  const context = await browser.newContext({ deviceScaleFactor: 2, ...options });
  const page = await context.newPage();
  await page.goto('http://localhost:9000');
  await page.waitForSelector('.terminal-line', { state: 'attached' });
  await sleep(1500);
  return page;
}

/** Record `page` while `act` runs, into /out/<name>.mp4 in real time. */
async function record(page, name, act) {
  const dir = `/out/${name}`;
  fs.mkdirSync(dir, { recursive: true });
  const shots = [];
  let running = true;
  const started = performance.now();
  const seconds = () => (performance.now() - started) / 1000;
  const camera = (async () => {
    while (running) {
      const at = seconds();
      const path = `${dir}/${shots.length}.jpg`;
      await page.screenshot({ path, type: 'jpeg', quality: 95 });
      shots.push({ at, path });
    }
  })();
  const mark = (label) => console.log(`${name} ${label} ${seconds().toFixed(2)}`);
  await act(mark);
  running = false;
  await camera;
  const list = shots.map(({ at, path }, i) => {
    const next = shots[i + 1]?.at ?? at + 0.1;
    return `file '${path}'\nduration ${(next - at).toFixed(3)}`;
  });
  fs.writeFileSync(`${dir}/list.txt`, list.join('\n'));
  const encode = `-v error -y -f concat -safe 0 -i ${dir}/list.txt -vf fps=30 -c:v libx264 -crf 20 -pix_fmt yuv420p /out/${name}.mp4`;
  const { status } = spawnSync('ffmpeg', encode.split(' '), { stdio: 'inherit' });
  if (status !== 0) throw new Error(`could not encode ${name}`);
  mark(`end, ${shots.length} shots`);
}

const run = async (page, command) => {
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
};
const split = async (page, key) => {
  await page.keyboard.press('Control+a');
  await page.keyboard.press(key);
  await sleep(900);
};
const answer = (page, name) => page.getByRole('button', { name }).first();

const newTab = (page) => split(page, 'c');

const laptop = await open({ viewport: { width: 960, height: 600 } });
await split(laptop, '\\');
await run(laptop, 'todo-api');
await split(laptop, '-');
await laptop.keyboard.press('Control+h');
await sleep(400);
await record(laptop, 'fix', async (mark) => {
  await run(laptop, 'clear; agent fix');
  await answer(laptop, /Commit/).waitFor();
  mark('asks');
  await sleep(1500);
  await answer(laptop, /Commit/).click();
  mark('answered');
  await sleep(1500);
});

await newTab(laptop);
await split(laptop, '\\');
await run(laptop, 'tmuxy open plan.md');
await sleep(2500);
await laptop.keyboard.press('Control+h');
await sleep(400);
await record(laptop, 'plan', async () => {
  await run(laptop, 'clear; agent plan');
  await sleep(9000);
});
await newTab(laptop);
await laptop.context().close();

const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await record(phone, 'phone', async (mark) => {
  await run(phone, 'clear; agent deploy');
  await answer(phone, /Deploy/).waitFor();
  mark('asks');
  await sleep(1200);
  await answer(phone, /Deploy/).tap();
  mark('answered');
  await sleep(2600);
});
await browser.close();
