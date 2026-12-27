/**
 * The watch page (`/?device=watch`, served as `watch.html`): what the panes of
 * a tab are doing, on an Apple Watch. A map of the tab and a list of its panes;
 * a tap on either opens that pane's text.
 *
 * It only looks. It never reports a size, which would shrink the session for
 * every other client, and a tab picked here moves nobody else.
 *
 * The watch's browser hides its address bar while the page scrolls down, an
 * animated scroll by the page included (an instant one leaves it). So every
 * view starts with a lead that is scrolled away as it opens (`settle`), and the
 * map is cut to the screen the bar leaves.
 */
import type { ClientState } from '../../domain/client';
import type { PaneId, WindowId } from '../../domain/ids';
import { PANE_STATE_LABEL } from '../../domain/paneState';
import { createLiveSession, el } from '../liveSession';
import { watchView, type WatchPane, type WatchView } from './view';
import './watch.css';

/** A state is the whole session: a watch asks for it sparingly. */
const REDRAW_MS = 1000;
/** How close to the end of a pane's text counts as reading its last line. */
const AT_END_PX = 24;
/** The page and the address bar have stopped moving after this long without a move. */
const STILL_MS = 150;

const status = el('header', 'watch-status', 'Connecting…');
const tabsBar = el('nav', 'watch-tabs');
const map = el('div', 'watch-map');
const list = el('div', 'watch-list');
const overview = el('main', 'watch-overview');
overview.append(status, tabsBar, map, list);

const back = el('button', 'watch-back');
const text = el('pre', 'watch-text');
const reader = el('section', 'watch-reader');
const page = el('div', 'watch-page');
// Under the text, where a pane opens: the browser draws nothing stuck to the top.
page.append(text, back);
reader.append(el('div', 'watch-lead'), page);
reader.hidden = true;
document.body.append(overview, reader);

let session: ClientState | null = null;
let view: WatchView | null = null;
let pickedTab: WindowId | null = null;
let openPane: PaneId | null = null;
let settled = false;

/** Where the open view rests: the overview on its tabs, a pane on its last line. */
const restingTop = () =>
  openPane === null ? tabsBar.offsetTop : document.documentElement.scrollHeight;

/**
 * The screen without the address bar, as the tallest window seen: the watch's
 * `lvh` is its height with the bar.
 */
let screenHeight = 0;
function measureScreen(): void {
  if (window.innerHeight <= screenHeight) return;
  screenHeight = window.innerHeight;
  document.documentElement.style.setProperty('--screen', `${screenHeight}px`);
}

/**
 * Scroll the lead away, and the browser's address bar with it. The bar moves
 * the page as it goes, and a state drawn on the way can stop the scroll short,
 * so the scroll is put right once, when both are still.
 */
let settling = false;
function settle(): void {
  settling = true;
  window.scrollTo({ top: restingTop(), behavior: 'smooth' });
}

let stillTimer: number | undefined;
function onMove(): void {
  window.clearTimeout(stillTimer);
  stillTimer = window.setTimeout(() => {
    measureScreen();
    if (settling) window.scrollTo(0, restingTop());
    settling = false;
  }, STILL_MS);
}
window.addEventListener('resize', onMove);
window.addEventListener('scroll', onMove, { passive: true });
// A finger on the page takes the scroll over.
window.addEventListener('touchstart', () => (settling = false), { passive: true });

/**
 * One button per item, kept from one state to the next: a button replaced
 * under a finger never gets its click.
 */
function fill<T extends { id: string; state: string }>(
  parent: HTMLElement,
  items: readonly T[],
  update: (node: HTMLElement, item: T) => void,
): void {
  while (parent.children.length > items.length) parent.lastElementChild?.remove();
  items.forEach((item, i) => {
    const node =
      (parent.children[i] as HTMLElement | undefined) ?? parent.appendChild(el('button', ''));
    node.dataset.id = item.id;
    node.dataset.state = item.state;
    update(node, item);
  });
}

/** The id of the button a tap landed on. */
const tappedId = (event: Event) =>
  (event.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;

function drawOverview(view: WatchView): void {
  fill(tabsBar, view.tabs, (node, tab) => {
    node.className = tab.shown ? 'watch-tab shown' : 'watch-tab';
    node.textContent = tab.label;
  });
  fill(map, view.panes, (node, pane) => {
    node.className = pane.active ? 'watch-box active' : 'watch-box';
    node.textContent = pane.command;
    for (const side of ['left', 'top', 'width', 'height'] as const) {
      node.style[side] = `${pane.box[side]}%`;
    }
  });
  fill(list, view.panes, (node, pane) => {
    node.className = 'watch-pane';
    if (node.children.length === 0) node.append(el('b', ''), el('i', ''), el('span', ''));
    const [command, state, lastLine] = node.children;
    command.textContent = pane.command;
    state.textContent = PANE_STATE_LABEL[pane.state];
    lastLine.textContent = pane.lines[pane.lines.length - 1] ?? '';
  });
}

function drawReader(pane: WatchPane): void {
  const { scrollHeight } = document.documentElement;
  const atEnd = window.scrollY + window.innerHeight >= scrollHeight - AT_END_PX;
  back.textContent = `‹ ${pane.command}`;
  back.dataset.state = pane.state;
  const next = pane.lines.join('\n');
  if (text.textContent === next) return;
  text.textContent = next;
  if (atEnd) window.scrollTo(0, restingTop());
}

function draw(): void {
  if (!session) return;
  view = watchView(session, pickedTab);
  const pane = view.panes.find((p) => p.id === openPane);
  if (openPane !== null && !pane) close();
  drawOverview(view);
  if (pane) drawReader(pane);
  if (!settled && view.panes.length > 0) {
    settled = true;
    settle();
  }
}

function open(event: Event): void {
  const id = tappedId(event);
  const pane = view?.panes.find((p) => p.id === id);
  if (!pane) return;
  openPane = pane.id;
  overview.hidden = true;
  reader.hidden = false;
  window.scrollTo(0, 0);
  drawReader(pane);
  settle();
}

function close(): void {
  openPane = null;
  reader.hidden = true;
  overview.hidden = false;
  window.scrollTo(0, 0);
  settle();
}

map.addEventListener('click', open);
list.addEventListener('click', open);
back.addEventListener('click', close);
tabsBar.addEventListener('click', (event) => {
  const id = tappedId(event);
  pickedTab = view?.tabs.find((tab) => tab.id === id)?.id ?? pickedTab;
  draw();
});

const live = createLiveSession({
  redrawMs: REDRAW_MS,
  onState: (state) => {
    session = state;
    draw();
  },
  onStatus: (message) => {
    status.textContent = message;
  },
  onConnected: () => live.scheduleRefresh(),
});
live.connect();
