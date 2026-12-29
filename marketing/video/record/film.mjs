/**
 * Drives the web app and records it, frame by frame, at twice its size. Runs
 * inside marketing/box.sh, by take.sh: `node film.mjs <scene>`. The agent is
 * Claude Code, so a take waits on its pane's state (`tmuxy pane list`), never on a
 * guess of how long it thinks.
 */
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

const { chromium } = createRequire('/opt/node/')('playwright');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const tmuxy = (...args) => promisify(execFile)('tmuxy', args, { timeout: 300_000 });
const URL = `http://localhost:${process.env.PORT}`;

const FPS = 30;
const LAPTOP = { viewport: { width: 960, height: 600 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** A mouse pointer drawn into the page, since a screenshot leaves it out. */
function drawPointer() {
  const pointer = document.createElement('div');
  pointer.innerHTML =
    '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M2 1 L2 18 L7 13.5 L10.5 21 L13.5 19.6 L10 12.4 L16.5 12.4 Z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  Object.assign(pointer.style, {
    position: 'fixed',
    left: '-40px',
    top: '-40px',
    zIndex: 2147483647,
    pointerEvents: 'none',
  });
  addEventListener('mousemove', (e) => {
    pointer.style.left = `${e.clientX - 2}px`;
    pointer.style.top = `${e.clientY - 1}px`;
  });
  addEventListener('DOMContentLoaded', () => document.body.append(pointer));
}

const browser = await chromium.launch({
  executablePath: '/opt/google/chrome/chrome',
  // Without it the screencast sends frames at CSS size, not at twice it.
  args: ['--no-sandbox', '--force-device-scale-factor=2'],
});

async function open(view) {
  const context = await browser.newContext({ deviceScaleFactor: 2, ...view });
  const page = await context.newPage();
  if (!view.isMobile) await page.addInitScript(drawPointer);
  await page.goto(URL);
  await page.waitForSelector('.terminal-line', { state: 'attached' });
  await sleep(1500);
  return page;
}

/**
 * Keep every frame of `page` until `save`, which writes /out/<name>.mp4 in real
 * time. Chrome sends a frame each time it paints, with the time it painted it.
 */
async function capture(page, name) {
  const dir = `/out/${name}`;
  fs.mkdirSync(dir, { recursive: true });
  const shots = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const path = `${dir}/${shots.length}.jpg`;
    fs.writeFileSync(path, Buffer.from(data, 'base64'));
    shots.push({ at: metadata.timestamp, path });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  const { width, height } = page.viewportSize();
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 92,
    maxWidth: width * 2,
    maxHeight: height * 2,
  });
  const stop = () => cdp.send('Page.stopScreencast');
  return { stop, save: (started, end) => encode(name, dir, shots, started, end) };
}

async function encode(name, dir, shots, started, end) {
  // A steady 30 frames a second, each the last one Chrome painted by then.
  const ffmpeg = spawn(
    'ffmpeg',
    `-v error -y -f image2pipe -c:v mjpeg -framerate ${FPS} -i - -c:v libx264 -crf 20 -pix_fmt yuv420p /out/${name}.mp4`.split(
      ' ',
    ),
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  let shot = 0;
  for (let t = started; t < end; t += 1 / FPS) {
    while (shots[shot + 1]?.at <= t) shot++;
    if (!ffmpeg.stdin.write(fs.readFileSync(shots[shot].path))) await once(ffmpeg.stdin, 'drain');
  }
  ffmpeg.stdin.end();
  const [code] = await once(ffmpeg, 'close');
  if (code !== 0) throw new Error(`could not encode ${name}`);
  fs.rmSync(dir, { recursive: true });
  const [length, first] = [end - started, shots[0].at - started].map((s) => s.toFixed(2));
  console.log(`${name} end ${length}, ${shots.length} frames, first at ${first}`);
}

/**
 * Record while `act` runs. `views` names the page of each clip: with more than
 * one, they share a clock, so the same second of each is the same moment.
 */
async function recordAll(views, act) {
  const names = Object.keys(views);
  const captures = await Promise.all(names.map((name) => capture(views[name], name)));
  const started = Date.now() / 1000;
  await act((label) =>
    console.log(`${names[0]} ${label} ${(Date.now() / 1000 - started).toFixed(2)}`),
  );
  const end = Date.now() / 1000;
  await Promise.all(captures.map(({ stop }) => stop()));
  for (const { save } of captures) await save(started, end);
}
const record = (page, name, act) => recordAll({ [name]: page }, act);

const run = async (page, command) => {
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
};
/** Type the way a person does, so the words can be read as they come. */
const say = async (page, words) => {
  await page.keyboard.type(words, { delay: 35 });
  await page.keyboard.press('Enter');
};
const prefix = async (page, key) => {
  await page.keyboard.press('Control+a');
  await page.keyboard.press(key);
  await sleep(900);
};

/**
 * Start Claude Code in the active pane, put away what it shows only on a first
 * start (an offer, a letter), then clear the screen down to its banner.
 */
async function startClaude(page, flags = '') {
  await run(page, `clear; claude ${flags}`);
  // Its footer, whichever mode it is in, or its offer of auto mode.
  const ready = page.getByText(/for shortcuts|to cycle|Make auto mode/).first();
  await ready.waitFor({ timeout: 60_000 });
  await sleep(1000);
  if (await page.getByText('Make auto mode').count()) {
    await page.keyboard.press('Escape');
    await sleep(1000);
  }
  if (await page.getByText("You've got mail").count()) {
    await run(page, '/letter');
    await sleep(2000);
    await page.keyboard.press('Escape');
    await sleep(1000);
  }
  await run(page, '/clear');
  await sleep(1500);
  for (const text of ["You've got mail", 'need authentication', 'Make auto mode']) {
    if (await page.getByText(text).count()) throw new Error(`Claude Code still shows "${text}"`);
  }
}
/**
 * Wait for Claude Code in `pane` to reach `state`; with `now`, a pane
 * already there counts. Start the wait before what should lead there.
 */
async function claudeIs(pane, state, now = false) {
  let counts = now;
  for (;;) {
    const { stdout } = await tmuxy('pane', 'list', '--all', '--json');
    const is = JSON.parse(stdout).find(({ id }) => id === pane)?.state;
    if (is === undefined) throw new Error(`no pane ${pane}`);
    if (is === state && counts) return;
    counts ||= is !== state;
    await sleep(250);
  }
}
const finished = (pane) => claudeIs(pane, 'idle');

/** Glide the pointer to the middle of `target`, a locator or an [x, y]. */
async function point(page, target) {
  let [x, y] = Array.isArray(target) ? target : [];
  if (!x) {
    const box = await target.boundingBox();
    [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  }
  await page.mouse.move(x, y, { steps: 14 });
  await sleep(200);
  return [x, y];
}
async function fromMenu(page, at, item) {
  const [x, y] = await point(page, at);
  await page.mouse.click(x, y, { button: 'right' });
  await sleep(600);
  const entry = page.getByRole('menuitem', { name: new RegExp(`^${item}`) });
  await point(page, entry);
  await entry.click();
  await sleep(900);
}

const SCENES = {
  /** Claude asks in another tab: the warning lights up, one click goes there. */
  async 'needs-you'() {
    const page = await open(LAPTOP);
    await startClaude(page);
    await prefix(page, 'c');
    await run(page, 'todo-api');
    await prefix(page, '\\');
    await run(page, 'clear; python3 -m unittest 2>&1 | tail -4');
    await page.keyboard.press('Control+1');
    await sleep(800);
    await record(page, 'needs-you', async (mark) => {
      await say(page, 'the test fails. fix it');
      mark('asked');
      await sleep(1500);
      await page.keyboard.press('Control+2');
      mark('away');
      await claudeIs('%0', 'needs-input', true);
      mark('needs you');
      await sleep(1500);
      const tab = page.getByRole('tab', { name: /^Tab 1/ });
      await point(page, tab);
      await tab.click();
      mark('clicked');
      await sleep(1600);
      const done = finished('%0');
      await page.keyboard.press('Enter');
      mark('approved');
      await done;
      mark('done');
      await sleep(2500);
    });
  },

  /** Claude is asked on the laptop and answered from the phone. */
  async phone() {
    const laptop = await open(LAPTOP);
    // This time the bug is fixed: the task is a small feature.
    await run(laptop, "sed -i 's/items\\[number\\]/items[number - 1]/' todo.py");
    await startClaude(laptop);
    let done;
    await record(laptop, 'phone-laptop', async (mark) => {
      done = finished('%0');
      await say(laptop, 'add an optional due date to TodoList.add');
      mark('asked');
      await claudeIs('%0', 'needs-input', true);
      mark('needs you');
      await sleep(2000);
    });
    // Only now: tmux sizes a window to its smallest client.
    const phone = await open(PHONE);
    await record(phone, 'phone', async (mark) => {
      // Claude may ask more than once: each ask is answered from the phone.
      const over = done.then(() => false);
      while (await Promise.race([claudeIs('%0', 'needs-input', true).then(() => true), over])) {
        mark('needs you');
        await sleep(1500);
        await phone.getByRole('button', { name: 'Enter', exact: true }).tap();
        mark('answered');
        await sleep(2000);
      }
      mark('done');
      await sleep(2500);
    });
  },

  /** One session on a laptop and a phone at once, each driving the other. */
  async sync() {
    const laptop = await open(LAPTOP);
    await run(laptop, "sed -i 's/items\\[number\\]/items[number - 1]/' todo.py");
    // An edit then asks as a diff, not as a shell line.
    await startClaude(laptop, '--append-system-prompt "Read and edit files with your file tools."');
    // Its banner scrolls away under the code.
    await run(laptop, '!cat todo.py');
    await sleep(6000);
    await prefix(laptop, 'c');
    await run(laptop, 'todo-api');
    await prefix(laptop, '\\');
    await run(laptop, 'clear; python3 -m unittest 2>&1 | tail -4');
    await laptop.keyboard.press('Control+1');
    const phone = await open(PHONE);
    await sleep(1000);
    await recordAll({ 'sync-laptop': laptop, 'sync-phone': phone }, async (mark) => {
      await sleep(500);
      const over = finished('%0').then(() => false);
      await say(laptop, 'add an optional due date to TodoList.add');
      mark('asked');
      // Answered on the phone, then on the laptop, in turns.
      let onPhone = true;
      while (await Promise.race([claudeIs('%0', 'needs-input', true).then(() => true), over])) {
        mark('needs you');
        await sleep(2000);
        if (onPhone) await phone.getByRole('button', { name: 'Enter', exact: true }).tap();
        else await laptop.keyboard.press('Enter');
        mark(`answered on the ${onPhone ? 'phone' : 'laptop'}`);
        onPhone = !onPhone;
        await sleep(2000);
      }
      mark('done');
      await sleep(2500);
      await phone.getByRole('tab', { name: /^Tab 2/ }).tap();
      mark('tab 2 on the phone');
      await sleep(3000);
      await laptop.keyboard.press('Control+1');
      mark('tab 1 on the laptop');
      await sleep(2000);
    });
  },

  /** Claude edits a plan while its markdown preview follows along. */
  async preview() {
    const page = await open(LAPTOP);
    await startClaude(page, '--permission-mode acceptEdits');
    await prefix(page, '\\');
    await run(page, 'tmuxy open plan.md');
    await sleep(2500);
    await page.keyboard.press('Control+h');
    await sleep(500);
    await record(page, 'preview', async (mark) => {
      const done = finished('%0');
      await say(
        page,
        'add a step to plan.md: email a reminder when a todo is late. add it to the diagram too',
      );
      mark('asked');
      await done;
      mark('done');
      await sleep(3000);
    });
  },

  /** Split, resize and look over the tabs, with only the mouse. */
  async mouse() {
    const page = await open(LAPTOP);
    await run(page, 'todo-api');
    await prefix(page, 'c');
    await run(page, 'clear; python3 -m unittest');
    await page.keyboard.press('Control+1');
    await page.mouse.move(700, 420);
    await sleep(800);
    await record(page, 'mouse', async (mark) => {
      await fromMenu(page, [480, 300], 'Split Pane Right');
      mark('split right');
      await run(page, 'ls');
      const divider = page.locator('.resize-divider').first();
      const [x, y] = await point(page, divider);
      await page.mouse.down();
      await page.mouse.move(x - 160, y, { steps: 24 });
      await page.mouse.up();
      mark('resized');
      await sleep(700);
      await fromMenu(page, [600, 200], 'Split Pane Below');
      mark('split below');
      await run(page, 'cat plan.md');
      await sleep(600);
      const overview = page.getByRole('button', { name: 'Toggle all tabs' });
      await point(page, overview);
      await overview.click();
      mark('overview');
      await sleep(2200);
      await overview.click();
      await sleep(1000);
    });
  },

  /** Claude Code's agent team: each teammate in a real tmux pane. */
  async team() {
    const page = await open(LAPTOP);
    await startClaude(page, '--permission-mode acceptEdits --teammate-mode tmux');
    await record(page, 'team', async (mark) => {
      await say(
        page,
        'start an agent team of two: one adds a due date to todo.py, one writes its test',
      );
      mark('asked');
      // The lead rests between its teammates' reports: watch the whole run,
      // and say yes for them when one of them asks.
      const end = Date.now() + 80_000;
      while (Date.now() < end) {
        const asked = claudeIs('%0', 'needs-input', true).then(() => true);
        if (await Promise.race([asked, sleep(3000).then(() => false)])) {
          mark('asks');
          await sleep(800);
          await page.keyboard.press('Enter');
          await sleep(1500);
        }
      }
      mark('end');
    });
  },

  /** A picture in a pane, then a floating pane over it. */
  async float() {
    const page = await open(LAPTOP);
    await run(page, 'todo-api');
    await prefix(page, '\\');
    await prefix(page, '-');
    await page.keyboard.press('Control+k');
    await sleep(800);
    await record(page, 'float', async (mark) => {
      await say(page, 'bash icat nyan-cat.gif');
      mark('picture');
      await sleep(2500);
      await page.keyboard.press('Control+j');
      await say(page, 'tmuxy pane float --width 64 --height 16');
      mark('float');
      await sleep(1200);
      await say(page, 'python3 -m unittest 2>&1 | tail -3');
      await sleep(2200);
      await say(page, 'exit');
      mark('closed');
      await sleep(1500);
    });
  },
};

const scene = SCENES[process.argv[2]];
if (!scene) throw new Error(`scenes: ${Object.keys(SCENES).join(', ')}`);
await scene();
await browser.close();
// A wait that lost its race is still running: it has nothing more to say.
process.exit(0);
