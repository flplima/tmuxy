/**
 * The e-ink page (`/?device=ereader`, served as `ereader.html`): a minimal
 * tmuxy for a browser too old or too slow for the app — the Kindle Scribe's
 * Silk, which is Chrome 80. Built for that engine (`vite.devices.config.ts`).
 *
 * It holds no model of its own (../liveSession.ts): each change is the whole
 * state drawn again, at most once per `REDRAW_MS`, since e-ink pays for every
 * repaint. The page sizes the session to its screen as any client does, through
 * the connection id the stream greets it with, and hands that size back when
 * it disconnects.
 */
import { TmuxOp, toTmuxCommand } from '../../domain/commands';
import type { PaneId } from '../../domain/ids';
import { createLiveSession, el } from '../liveSession';
import { ereaderView, runHtml, type EreaderView } from './grid';
import './ereader.css';
import { wholeCells } from '../../domain/cellGeometry';

/** The least time between two redraws: an e-ink refresh is slow and flashes. */
const REDRAW_MS = 700;
const FONT_KEY = 'tmuxy-ereader-font';
const FONT_MIN = 10;
const FONT_MAX = 32;

/** The key row, left to right: label and tmux key name. */
const KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Esc', 'Escape'],
  ['Tab', 'Tab'],
  ['^C', 'C-c'],
  ['^D', 'C-d'],
  ['⌫', 'BSpace'],
  ['←', 'Left'],
  ['↓', 'Down'],
  ['↑', 'Up'],
  ['→', 'Right'],
  ['PgUp', 'PPage'],
  ['PgDn', 'NPage'],
  ['⏎', 'Enter'],
];

let view: EreaderView | null = null;
/** Each drawn row's markup, to repaint only the rows that changed. */
const rowHtml: string[] = [];

const tabsBar = el('nav', 'ereader-tabs');
const fontDown = el('button', 'ereader-font', 'A−');
const fontUp = el('button', 'ereader-font', 'A+');
const header = el('header', 'ereader-header');
header.append(tabsBar, fontDown, fontUp);

const screen = el('div', 'ereader-screen');
const status = el('div', 'ereader-status', 'Connecting…');
const probe = el('span', 'ereader-probe', 'MMMMMMMMMM');

const keys = el('div', 'ereader-keys');
for (const [label, key] of KEYS) {
  const button = el('button', 'ereader-key', label);
  button.dataset.key = key;
  keys.append(button);
}

const form = el('form', 'ereader-input');
const input = el('input', 'ereader-text');
input.type = 'text';
input.autocapitalize = 'off';
input.autocomplete = 'off';
input.spellcheck = false;
input.placeholder = 'Type, then Send (Enter included)';
const send = el('button', 'ereader-send', 'Send');
send.type = 'submit';
form.append(input, send);

const footer = el('footer', 'ereader-footer');
footer.append(keys, form, status);
document.body.append(header, screen, probe, footer);

function setStatus(text: string): void {
  status.textContent = text;
  status.hidden = text === '';
}

/**
 * Commands go out one at a time, each after the last was answered: two
 * requests in flight can reach the server in either order, and text sent
 * before its Enter must arrive before it.
 */
let sent: Promise<unknown> = Promise.resolve();
function run(op: TmuxOp): void {
  const tmuxCommand = toTmuxCommand(op);
  sent = sent
    .then(() => live.command('run_tmux_command', { command: tmuxCommand }))
    .catch((e: unknown) => setStatus(String(e)));
}

function drawTabs(next: EreaderView): void {
  tabsBar.textContent = '';
  for (const tab of next.tabs) {
    const button = el('button', tab.active ? 'ereader-tab active' : 'ereader-tab', tab.label);
    button.dataset.window = tab.id;
    tabsBar.append(button);
  }
}

function draw(next: EreaderView): void {
  const tabsChanged =
    view === null ||
    view.tabs.length !== next.tabs.length ||
    view.tabs.some(
      (t, i) =>
        t.id !== next.tabs[i].id ||
        t.label !== next.tabs[i].label ||
        t.active !== next.tabs[i].active,
    );
  view = next;
  if (tabsChanged) drawTabs(next);
  // Repaint only the rows that changed: every write is an e-ink refresh.
  next.rows.forEach((row, i) => {
    const html = row.map(runHtml).join('');
    if (rowHtml[i] === html) return;
    const line =
      (screen.children[i] as HTMLElement | undefined) ?? screen.appendChild(el('div', 'row'));
    line.innerHTML = html;
    rowHtml[i] = html;
  });
  while (screen.children.length > next.rows.length) screen.lastElementChild?.remove();
  rowHtml.length = next.rows.length;
}

/** The cells the screen holds at the current font size. */
function measure(): { cols: number; rows: number } {
  const box = probe.getBoundingClientRect();
  const cellWidth = box.width / 10;
  const cellHeight = box.height;
  const area = screen.getBoundingClientRect();
  return {
    cols: Math.max(20, wholeCells(area.width, cellWidth)),
    rows: Math.max(5, wholeCells(area.height, cellHeight)),
  };
}

async function sendSize(): Promise<void> {
  if (!live.isConnected()) return;
  const { cols, rows } = measure();
  await live.command('set_client_size', { cols, rows }).catch(() => undefined);
  live.scheduleRefresh();
}

function setFont(px: number): void {
  const size = Math.min(FONT_MAX, Math.max(FONT_MIN, px));
  document.documentElement.style.setProperty('--ereader-font', `${size}px`);
  localStorage.setItem(FONT_KEY, String(size));
}

function fontSize(): number {
  return Number(localStorage.getItem(FONT_KEY)) || 16;
}

const live = createLiveSession({
  redrawMs: REDRAW_MS,
  onState: (state) => draw(ereaderView(state)),
  onStatus: setStatus,
  onConnected: () => void sendSize(),
});

function target(): PaneId | null {
  return view?.target ?? null;
}

keys.addEventListener('click', (event) => {
  const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
  const pane = target();
  if (key && pane) run(TmuxOp.SendKeys({ target: pane, keys: key }));
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const pane = target();
  if (!pane) return;
  if (input.value !== '') run(TmuxOp.SendText({ target: pane, text: input.value }));
  run(TmuxOp.SendKeys({ target: pane, keys: 'Enter' }));
  input.value = '';
});

tabsBar.addEventListener('click', (event) => {
  const id = (event.target as HTMLElement).closest<HTMLElement>('[data-window]')?.dataset.window;
  const tab = view?.tabs.find((t) => t.id === id);
  if (tab && !tab.active) run(TmuxOp.SelectWindow({ target: tab.id }));
});

/** A tap on a pane that is not the keyboard's makes it the keyboard's. */
screen.addEventListener('click', (event) => {
  if (!view) return;
  const box = probe.getBoundingClientRect();
  const area = screen.getBoundingClientRect();
  const col = Math.floor((event.clientX - area.left + screen.scrollLeft) / (box.width / 10));
  const row = Math.floor((event.clientY - area.top + screen.scrollTop) / box.height);
  const pane = view.panes.find(
    (p) => col >= p.x && col < p.x + p.width && row >= p.y && row < p.y + p.height,
  );
  if (!pane || pane.id === view.target) return;
  run(TmuxOp.SelectPane({ paneId: pane.id }));
  // Keys typed before the next state arrives belong to the tapped pane.
  view = { ...view, target: pane.id };
});

fontDown.addEventListener('click', () => {
  setFont(fontSize() - 2);
  void sendSize();
});
fontUp.addEventListener('click', () => {
  setFont(fontSize() + 2);
  void sendSize();
});

let resizeTimer: number | undefined;
window.addEventListener('resize', () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => void sendSize(), 300);
});

setFont(fontSize());
live.connect();
