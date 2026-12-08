/**
 * The plain mock of the UI (`uiMock.css`): what the design draws, from a
 * plain description of a session (`MockScene`, built from the same recording
 * the app story replays by `sceneFromFixture`). No app component, no state
 * machine: elements and one stylesheet.
 *
 * Two numbers come from the page rather than the scene, because the theme
 * decides them: the cell (the terminal font's advance, snapped to a device
 * pixel as every terminal grid is) and the theme's pane padding. How that
 * padding is shared out over tmux's splits is the app's rule
 * (`domain/paneSlack.ts`), too intricate to restate here; the mock takes each
 * card's share from it, and `Mocked App/Pane Layout` holds the share-out.
 */

import { useEffect, useState, type CSSProperties } from 'react';
import { measureCellMetrics } from '../../infra/dom/cellMetrics';
import { gridSlack } from '../../domain/paneSlack';
import type { PaneTree } from '../../domain/wire';
import { CloseGlyph, MenuGlyph, OverviewGlyph, SidebarGlyph, TERMINAL_GLYPH } from './mockGlyphs';
import type { MockRun } from './mockCells';
import './uiMock.css';

export interface MockPaneSpec {
  id: string;
  /** tmux's own geometry, in cells. */
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  active: boolean;
  /** Each recorded row, as runs of one colour and weight. */
  rows: MockRun[][];
  /** The block cursor on the active pane's cell, with the character under it. */
  cursor: { x: number; y: number; char: string } | null;
}

export interface MockHint {
  key: string;
  label: string;
}

export interface MockScene {
  tabs: { name: string; active: boolean }[];
  panes: MockPaneSpec[];
  /** tmux's split tree, which the padding is shared along. */
  tree: PaneTree | null;
  status: { hints: MockHint[]; host: string; session: string };
  /** Floats over the active tab, sized in cells (the pane header comes on top). */
  floats: { id: string; cols: number; rows: number; title: string }[];
}

interface ThemeCell {
  cw: number;
  /** The letter-spacing that pads the font's advance to the cell. */
  gap: number;
  padding: number;
}

function measure(): ThemeCell {
  const padding = getComputedStyle(document.documentElement).getPropertyValue('--pane-padding');
  const { cellWidth, cellGap } = measureCellMetrics();
  return { cw: cellWidth, gap: cellGap, padding: parseFloat(padding) || 0 };
}

/** The cell and padding of the theme that is on, measured again when it changes. */
function useThemeCell(): ThemeCell {
  const [cell, setCell] = useState<ThemeCell>(measure);
  useEffect(() => {
    const update = () =>
      setCell((was) => {
        const now = measure();
        return now.cw === was.cw && now.gap === was.gap && now.padding === was.padding ? was : now;
      });
    // A theme is a stylesheet swapped in <head> and a class on <html>; its
    // font arrives after both.
    const observer = new MutationObserver(update);
    observer.observe(document.head, { childList: true, subtree: true, attributes: true });
    observer.observe(document.documentElement, { attributes: true });
    document.fonts.addEventListener('loadingdone', update);
    void document.fonts.ready.then(update);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', update);
    };
  }, []);
  return cell;
}

const NUMERALS = '➊➋➌➍➎➏➐➑➒';

/** The header's icon, title and close, as a tiled pane and a float draw them. */
function MockHead({ title, close }: { title: string; close: boolean }) {
  return (
    <div className="uim-head">
      <span className="uim-icon">
        <span className="uim-icon-glyph">{TERMINAL_GLYPH}</span>
      </span>
      <span className="uim-titles">
        <span className="uim-tab-title">
          <span className="uim-title">{title}</span>
        </span>
      </span>
      {close && (
        <span className="uim-close" aria-hidden="true">
          ✕
        </span>
      )}
    </div>
  );
}

const runStyle = (run: MockRun): CSSProperties => ({
  color: run.color,
  backgroundColor: run.background,
  fontWeight: run.bold ? 'bold' : undefined,
  fontStyle: run.italic ? 'italic' : undefined,
  textDecorationLine: run.underline ? 'underline' : undefined,
});

/** The pane's rows, each run a span. */
function MockText({ pane }: { pane: MockPaneSpec }) {
  return (
    <div className="uim-text-area">
      <div className="uim-text">
        {pane.rows.map((runs, y) => (
          <div key={y} className="uim-row">
            {runs.map((run, i) => (
              <span key={i} style={runStyle(run)}>
                {run.text}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A pane's box on the grid, in cells and the pixels of its theme padding. */
function paneVars(pane: MockPaneSpec, slack: Slack): CSSProperties {
  const headerRows = pane.y > 0 ? 1 : 0;
  return {
    '--col': pane.x - 0.5,
    '--row': pane.y - headerRows,
    '--cols': pane.width + 1,
    '--rows': pane.height + headerRows,
    '--text-cols': pane.width,
    '--text-rows': pane.height,
    '--sx': `${slack.beforeX}px`,
    '--sy': `${slack.beforeY}px`,
    '--sw': `${slack.extraX}px`,
    '--sh': `${slack.extraY}px`,
  } as CSSProperties;
}

function MockPane({ pane, slack }: { pane: MockPaneSpec; slack: Slack }) {
  return (
    <section
      className={pane.active ? 'uim-pane uim-pane-on' : 'uim-pane'}
      data-pane-id={pane.id}
      aria-label={`Mock pane ${pane.id}`}
      style={paneVars(pane, slack)}
    >
      <MockHead title={pane.title} close />
      <MockText pane={pane} />
    </section>
  );
}

/**
 * The cursor's block over its cell, with the character under it. On the grid
 * rather than in its pane, as the app draws it on a layer of its own over
 * every pane: inside the pane's layer it would land a fraction of a pixel off.
 */
function MockCursor({ pane, slack }: { pane: MockPaneSpec; slack: Slack }) {
  if (!pane.cursor) return null;
  const { x, y, char } = pane.cursor;
  const style = { ...paneVars(pane, slack), '--cx': x, '--cy': y } as CSSProperties;
  return (
    <span className="uim-term-cursor" data-pane-id={pane.id} style={style}>
      {char}
    </span>
  );
}

/** The status line: the key hints on the left, the host and session on the right. */
function MockStatus({ hints, host, session }: MockScene['status']) {
  return (
    <footer className="uim-status">
      <span className="uim-hints">
        {hints.map((hint, i) => (
          <span key={hint.key}>
            {i > 0 && <span className="uim-hint-sep"> · </span>}
            <span className="uim-hint-bracket">[</span>
            <kbd className="uim-hint-key">{hint.key}</kbd>
            <span className="uim-hint-bracket">]</span>{' '}
            <span className="uim-hint-label">{hint.label}</span>
          </span>
        ))}
      </span>
      <span className="uim-status-right">
        <span className="uim-host">{host}</span>
        <span className="uim-session">{session}</span>
      </span>
    </footer>
  );
}

type Slack = { beforeX: number; extraX: number; beforeY: number; extraY: number };
const NONE: Slack = { beforeX: 0, extraX: 0, beforeY: 0, extraY: 0 };

export function UiMock({
  scene,
  frame,
  cols,
  rows,
}: {
  scene: MockScene;
  frame: { width: number; height: number };
  /** The grid tmux drew, in cells. */
  cols: number;
  rows: number;
}) {
  const { cw, gap, padding } = useThemeCell();
  const tiles = scene.panes.map((p) => ({ ...p, tmuxId: p.id }));
  const slack = gridSlack(tiles, padding, scene.tree);
  const grid = {
    width: `calc(${cols} * var(--cw) + ${slack.width}px)`,
    height: `calc(${rows} * var(--ch) + ${slack.height}px)`,
  };
  return (
    <div
      className="uim"
      data-ui-mock
      style={
        {
          width: frame.width,
          height: frame.height,
          '--cw': `${cw}px`,
          '--cell-gap': `${gap}px`,
        } as CSSProperties
      }
    >
      <nav className="uim-tabs" aria-label="Mock tabs">
        <span className="uim-cluster">
          <span className="uim-btn uim-menu" data-bar-button="menu">
            <MenuGlyph />
          </span>
          <span className="uim-btn" data-bar-button="left sidebar">
            <SidebarGlyph side="left" />
          </span>
        </span>
        <span className="uim-tablist">
          {scene.tabs.map((tab, i) => (
            <span
              key={tab.name}
              className={tab.active ? 'uim-tab uim-tab-on' : 'uim-tab'}
              data-tab={tab.name}
            >
              <span className="uim-tab-n">{NUMERALS[i]}</span>
              <span className="uim-tab-name">{tab.name}</span>
              <span className="uim-tab-x">
                <span>
                  <CloseGlyph />
                </span>
              </span>
            </span>
          ))}
        </span>
        <span className="uim-actions">
          <span className="uim-btn uim-new-tab" data-bar-button="new tab">
            +
          </span>
          <span className="uim-btn" data-bar-button="tab overview">
            <OverviewGlyph />
          </span>
        </span>
        <span className="uim-cluster">
          <span className="uim-btn" data-bar-button="right sidebar">
            <SidebarGlyph side="right" />
          </span>
        </span>
      </nav>
      <div className="uim-body">
        <div className="uim-grid" style={grid}>
          {scene.panes.map((pane) => (
            <MockPane key={pane.id} pane={pane} slack={slack.panes.get(pane.id) ?? NONE} />
          ))}
          {scene.panes.map((pane) => (
            <MockCursor key={pane.id} pane={pane} slack={slack.panes.get(pane.id) ?? NONE} />
          ))}
        </div>
        {scene.floats.map((f) => (
          <section
            key={f.id}
            className="uim-float"
            data-float-id={f.id}
            aria-label={`Mock float ${f.id}`}
            style={{ '--float-cols': f.cols, '--float-rows': f.rows } as CSSProperties}
          >
            <MockHead title={f.title} close={false} />
          </section>
        ))}
      </div>
      <MockStatus {...scene.status} />
    </div>
  );
}
