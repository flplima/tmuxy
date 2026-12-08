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
  lines: string[];
}

export interface MockScene {
  tabs: { name: string; active: boolean }[];
  panes: MockPaneSpec[];
  /** tmux's split tree, which the padding is shared along. */
  tree: PaneTree | null;
  status: { left: string; right: string };
  /** Floats over the active tab, sized in cells (the pane header comes on top). */
  floats: { id: string; cols: number; rows: number; title: string }[];
}

interface ThemeCell {
  cw: number;
  padding: number;
}

function measure(): ThemeCell {
  const padding = getComputedStyle(document.documentElement).getPropertyValue('--pane-padding');
  return { cw: measureCellMetrics().cellWidth, padding: parseFloat(padding) || 0 };
}

/** The cell and padding of the theme that is on, measured again when it changes. */
function useThemeCell(): ThemeCell {
  const [cell, setCell] = useState<ThemeCell>(measure);
  useEffect(() => {
    const update = () =>
      setCell((was) => {
        const now = measure();
        return now.cw === was.cw && now.padding === was.padding ? was : now;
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

const TerminalIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
    <path d="M4.5 6l2 2-2 2M8 10.5h3.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/*
 * The top bar's buttons, drawn as the app draws them (`AppMenu`,
 * `SidebarGlyph`, `TabOverviewToggle`, `NewTabButton`): the same 16px glyphs,
 * restated here so the mock imports no app component.
 */
const MenuGlyph = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <rect x="2" y="3" width="12" height="1.5" rx="0.5" />
    <rect x="2" y="7.25" width="12" height="1.5" rx="0.5" />
    <rect x="2" y="11.5" width="12" height="1.5" rx="0.5" />
  </svg>
);

const SidebarGlyph = ({ side }: { side: 'left' | 'right' }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
    <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" strokeWidth="1.3" />
    <rect
      x={side === 'left' ? 2 : 9.5}
      y="2.75"
      width="4.5"
      height="10.5"
      rx="1.5"
      fill="currentColor"
      stroke="none"
    />
  </svg>
);

const OverviewGlyph = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
    <rect x="2" y="2" width="5" height="5" rx="1" />
    <rect x="9" y="2" width="5" height="5" rx="1" />
    <rect x="2" y="9" width="5" height="5" rx="1" />
    <rect x="9" y="9" width="5" height="5" rx="1" />
  </svg>
);

function MockPane({ pane, slack }: { pane: MockPaneSpec; slack: Slack }) {
  const headerRows = pane.y > 0 ? 1 : 0;
  const style = {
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
  return (
    <section
      className={pane.active ? 'uim-pane uim-pane-on' : 'uim-pane'}
      data-pane-id={pane.id}
      aria-label={`Mock pane ${pane.id}`}
      style={style}
    >
      <div className="uim-head">
        <span className="uim-icon">
          <TerminalIcon />
        </span>
        <span className="uim-titles">
          <span className="uim-tab-title">
            <span className="uim-title">{pane.title}</span>
          </span>
        </span>
        <span className="uim-close" aria-hidden="true">
          ✕
        </span>
      </div>
      <div className="uim-text-area">
        <div className="uim-text">{pane.lines.join('\n')}</div>
      </div>
    </section>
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
  const { cw, padding } = useThemeCell();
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
      style={{ width: frame.width, height: frame.height, '--cw': `${cw}px` } as CSSProperties}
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
                <span>✕</span>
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
        </div>
        {scene.floats.map((f) => (
          <section
            key={f.id}
            className="uim-float"
            data-float-id={f.id}
            aria-label={`Mock float ${f.id}`}
            style={{ '--float-cols': f.cols, '--float-rows': f.rows } as CSSProperties}
          >
            <div className="uim-head">
              <span className="uim-icon">
                <TerminalIcon />
              </span>
              <span className="uim-titles">
                <span className="uim-tab-title">
                  <span className="uim-title">{f.title}</span>
                </span>
              </span>
            </div>
          </section>
        ))}
      </div>
      <footer className="uim-status">
        <span>{scene.status.left}</span>
        <span>{scene.status.right}</span>
      </footer>
    </div>
  );
}
