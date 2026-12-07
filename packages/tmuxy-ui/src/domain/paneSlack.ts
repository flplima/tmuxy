import { coveringCells } from './cellGeometry';
import type { PaneTree } from './wire';
import {
  dividerBox,
  findZoomedPane,
  paneBox,
  type DividerSpan,
  type GridOffset,
  type PaneBox,
  type PaneBoxInput,
  type PaneSlack,
} from './paneGeometry';

/**
 * A theme's inner pane padding (`--pane-padding`, styles.css) laid out over
 * tmux's cell grid. The text cannot shrink, so the room comes from the
 * window: this client asks tmux for fewer cells, as many as the row (and the
 * column) with the most panes needs for a padding on each side of each of
 * them, and the pixels left over are shared out between the panes' cards.
 *
 * The panes are cut into tmux's own splits (side by side, one over another)
 * from their geometry. Along an axis, a split's panes each get what they need
 * (two paddings per pane across them) and a share of what is left in
 * proportion to their cells; panes stacked the other way each get the whole of
 * their parent's room. So the cards still tile edge to edge with their outer
 * edges aligned, and a pane with fewer splits beside it gets more slack, which
 * `.pane-content` spends half on each side: its text sits centred in its card.
 *
 * With no padding every pane's slack is zero, and the grid is the cells.
 */

export interface SlackPane extends PaneBoxInput {
  tmuxId: string;
}

/** The extra pixels the whole grid takes, and each pane's share of them. */
export interface GridSlack {
  width: number;
  height: number;
  panes: ReadonlyMap<string, PaneSlack>;
}

export const NO_SLACK: GridSlack = { width: 0, height: 0, panes: new Map() };

type Axis = 'x' | 'y';

type SplitNode =
  | { kind: 'leaf'; pane: SlackPane }
  /** Children laid out along `axis`, each one past the one before. */
  | { kind: 'split'; axis: Axis; children: SplitNode[] }
  /** Panes no split separates (never a tmux layout): each takes the whole room. */
  | { kind: 'stack'; children: SplitNode[] };

const start = (p: SlackPane, axis: Axis) => (axis === 'x' ? p.x : p.y);
const end = (p: SlackPane, axis: Axis) => (axis === 'x' ? p.x + p.width : p.y + p.height);

/**
 * The panes in runs along `axis`: a run ends where no pane crosses the
 * separator after it. A pane that starts on that separator (a split elsewhere
 * whose own separator is one cell off) crosses it: the separator is a cell of
 * its own, so the next run starts past it.
 */
function runsAlong(panes: SlackPane[], axis: Axis): SlackPane[][] {
  const sorted = [...panes].sort((a, b) => start(a, axis) - start(b, axis));
  const runs: SlackPane[][] = [];
  let reach = -Infinity;
  for (const pane of sorted) {
    if (start(pane, axis) > reach) runs.push([]);
    runs[runs.length - 1].push(pane);
    reach = Math.max(reach, end(pane, axis));
  }
  return runs;
}

function splitTree(panes: SlackPane[]): SplitNode {
  if (panes.length === 1) return { kind: 'leaf', pane: panes[0] };
  for (const axis of ['x', 'y'] as const) {
    const runs = runsAlong(panes, axis);
    if (runs.length > 1) return { kind: 'split', axis, children: runs.map(splitTree) };
  }
  return { kind: 'stack', children: panes.map((pane) => ({ kind: 'leaf', pane })) };
}

/**
 * tmux's own split tree over `panes`, when it names exactly those panes: it
 * stays the same while a divider is dragged, where the geometry's splits
 * would regroup the moment the dragged edge lines up with another split's.
 */
function treeSplits(tree: PaneTree, panes: SlackPane[]): SplitNode | null {
  const byId = new Map(panes.map((p) => [p.tmuxId, p]));
  let named = 0;
  const walk = (node: PaneTree): SplitNode | null => {
    if (typeof node === 'string') {
      const pane = byId.get(node);
      if (!pane) return null;
      named += 1;
      return { kind: 'leaf', pane };
    }
    const children: SplitNode[] = [];
    for (const child of node.children) {
      const split = walk(child);
      if (!split) return null;
      children.push(split);
    }
    if (children.length === 1) return children[0];
    // `vertical`: stacked top to bottom.
    return { kind: 'split', axis: node.vertical ? 'y' : 'x', children };
  };
  const root = walk(tree);
  return root && named === panes.length ? root : null;
}

/** How many panes lie across `node` along `axis`, at most: the paddings it needs, in pairs. */
function needAlong(node: SplitNode, axis: Axis): number {
  if (node.kind === 'leaf') return 1;
  const needs = node.children.map((child) => needAlong(child, axis));
  if (node.kind === 'split' && node.axis === axis) return needs.reduce((a, b) => a + b, 0);
  return Math.max(...needs);
}

function cellsAlong(node: SplitNode, axis: Axis): number {
  if (node.kind === 'leaf') return end(node.pane, axis) - start(node.pane, axis);
  const cells = node.children.map((child) => cellsAlong(child, axis));
  return node.kind === 'split' && node.axis === axis
    ? cells.reduce((a, b) => a + b, 0)
    : Math.max(...cells);
}

function share(
  node: SplitNode,
  axis: Axis,
  before: number,
  extra: number,
  pair: number,
  out: Map<string, PaneSlack>,
): void {
  if (node.kind === 'leaf') {
    const slack = out.get(node.pane.tmuxId) ?? { beforeX: 0, extraX: 0, beforeY: 0, extraY: 0 };
    out.set(
      node.pane.tmuxId,
      axis === 'x'
        ? { ...slack, beforeX: before, extraX: extra }
        : { ...slack, beforeY: before, extraY: extra },
    );
    return;
  }
  if (node.kind === 'stack' || node.axis !== axis) {
    for (const child of node.children) share(child, axis, before, extra, pair, out);
    return;
  }
  const needs = node.children.map((child) => needAlong(child, axis) * pair);
  const cells = node.children.map((child) => cellsAlong(child, axis));
  const surplus = extra - needs.reduce((a, b) => a + b, 0);
  const totalCells = cells.reduce((a, b) => a + b, 0);
  // Whole pixels: each child's edge is the rounded running total, so the
  // cards meet exactly and the last one ends where the parent does.
  let running = 0;
  let edge = 0;
  node.children.forEach((child, i) => {
    running += needs[i] + (totalCells > 0 ? (surplus * cells[i]) / totalCells : 0);
    const next = i === node.children.length - 1 ? extra : Math.round(running);
    share(child, axis, before + edge, next - edge, pair, out);
    edge = next;
  });
}

/**
 * The slack of the panes of one window for a `padding` of so many pixels,
 * shared along tmux's split `layout` when it names exactly these panes, else
 * along the splits their geometry shows. A zoomed pane (it spans the grid
 * over the others) takes the whole room; the others keep their split's.
 */
export function gridSlack(
  panes: readonly SlackPane[],
  padding: number,
  layout: PaneTree | null = null,
): GridSlack {
  const pad = Math.max(0, Math.round(padding));
  if (pad === 0 || panes.length === 0) return NO_SLACK;
  const zoomed = panes.length > 1 ? findZoomedPane(panes) : null;
  const tiled = zoomed ? panes.filter((p) => p !== zoomed) : [...panes];
  const tree = (!zoomed && layout && treeSplits(layout, tiled)) || splitTree(tiled);
  const pair = pad * 2;
  const width = needAlong(tree, 'x') * pair;
  const height = needAlong(tree, 'y') * pair;
  const out = new Map<string, PaneSlack>();
  share(tree, 'x', 0, width, pair, out);
  share(tree, 'y', 0, height, pair, out);
  if (zoomed) out.set(zoomed.tmuxId, { beforeX: 0, extraX: width, beforeY: 0, extraY: height });
  return { width, height, panes: out };
}

/** How many panes lie across tmux's split tree, at most, along each axis. */
function treeNeeds(tree: PaneTree): { x: number; y: number } {
  if (typeof tree === 'string') return { x: 1, y: 1 };
  const needs = tree.children.map(treeNeeds);
  const sum = (axis: 'x' | 'y') => needs.reduce((a, n) => a + n[axis], 0);
  const max = (axis: 'x' | 'y') => Math.max(...needs.map((n) => n[axis]));
  // `vertical`: stacked top to bottom.
  return tree.vertical ? { x: max('x'), y: sum('y') } : { x: sum('x'), y: max('y') };
}

/**
 * The room a window's padding takes, in pixels: from tmux's split tree when
 * there is one, which a zoom leaves alone, so zooming in does not resize the
 * window; else from the panes' geometry.
 */
export function paddingRoom(
  panes: readonly SlackPane[],
  tree: PaneTree | null,
  padding: number,
): { width: number; height: number } {
  const pair = Math.max(0, Math.round(padding)) * 2;
  if (pair === 0) return { width: 0, height: 0 };
  if (!tree) return gridSlack(panes, padding);
  const needs = treeNeeds(tree);
  return { width: needs.x * pair, height: needs.y * pair };
}

/** The cells the slack takes from the window: what this client asks tmux for less. */
export function slackCells(
  slack: Pick<GridSlack, 'width' | 'height'>,
  charWidth: number,
  charHeight: number,
): { cols: number; rows: number } {
  return {
    cols: charWidth > 0 ? coveringCells(slack.width, charWidth) : 0,
    rows: charHeight > 0 ? coveringCells(slack.height, charHeight) : 0,
  };
}

/**
 * A divider's hit area on padded cards: on the edge the cards beside it share,
 * as long as they run, `thickness` pixels across. With no slack this is
 * `dividerBox`'s box.
 */
export function slackDividerBox(
  div: DividerSpan,
  panes: readonly SlackPane[],
  slack: GridSlack,
  charWidth: number,
  charHeight: number,
  offset: GridOffset,
  thickness: number,
): PaneBox {
  if (slack === NO_SLACK) return dividerBox(div, charWidth, charHeight, offset, thickness);
  const vertical = div.orientation === 'v';
  const beside = panes
    .filter((p) =>
      vertical
        ? p.x + p.width === div.axisPos && p.y < div.end && p.y + p.height > div.start
        : p.y + p.height === div.axisPos && p.x < div.end && p.x + p.width > div.start,
    )
    .map((p) => paneBox(p, charWidth, charHeight, offset.x, offset.y, slack.panes.get(p.tmuxId)));
  if (beside.length === 0) return dividerBox(div, charWidth, charHeight, offset, thickness);
  if (vertical) {
    const top = Math.min(...beside.map((b) => b.top));
    return {
      left: beside[0].left + beside[0].width - thickness / 2,
      top,
      width: thickness,
      height: Math.max(...beside.map((b) => b.top + b.height)) - top,
    };
  }
  const left = Math.min(...beside.map((b) => b.left)) + charWidth / 2;
  return {
    left,
    top: beside[0].top + beside[0].height - thickness / 2,
    width: Math.max(...beside.map((b) => b.left + b.width)) - charWidth / 2 - left,
    height: thickness,
  };
}
