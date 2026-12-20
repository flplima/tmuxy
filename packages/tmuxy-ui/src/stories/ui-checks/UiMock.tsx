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

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { measureCellMetrics } from '../../infra/dom/cellMetrics';
import { gridSlack } from '../../domain/paneSlack';
import type { PaneTree } from '../../domain/wire';
import { CloseGlyph, MenuGlyph, OverviewGlyph, SidebarGlyph, TERMINAL_GLYPH } from './mockGlyphs';
import type { MockRun } from './mockCells';
import { stackSteps } from './mockStack';
import { stackFade, stackInset, type PaneFold } from '../../domain/stackFold';
import './uiMock.css';
import './mockStack.css';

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
  /** What leads the header in place of the shell's icon (a working pane's state mark). */
  icon?: string;
  /** A pane group's members, by title, in order: the header is shared out between them. */
  members?: string[];
  /** Which member is shown, by its place in `members`. */
  shown?: number;
  /**
   * A folded card in a stack's fixed fold area (domain/stackFold.ts, as the
   * app maps it): the rows it is drawn on, in fractions of a row, in place of
   * tmux's own, its step back, and which side of a folded row of panes side
   * by side it is (its card stands in on its outer side only).
   */
  fold?: PaneFold;
}

export interface MockHint {
  key: string;
  label: string;
}

export interface MockScene {
  /** `stacked`: the tab's rows are a stack (`@tmuxy-collapsible`), which its badge shows. */
  tabs: { name: string; active: boolean; stacked?: boolean }[];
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
export function useThemeCell(): ThemeCell {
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

/** The tab list, then the new tab and Tab Overview buttons after it (the phone's strip too). */
/** The Nerd Font stacked-panes glyph a stacked tab's badge shows (components/bars/TabArea.tsx). */
const STACK_GLYPH = '\uf51e';

export function MockTabStrip({ tabs }: { tabs: MockScene['tabs'] }) {
  return (
    <>
      <span className="uim-tablist">
        {tabs.map((tab, i) => (
          <span
            key={tab.name}
            className={tab.active ? 'uim-tab uim-tab-on' : 'uim-tab'}
            data-tab={tab.name}
          >
            <span className="uim-tab-n">{NUMERALS[i]}</span>
            <span className="uim-tab-name">{tab.name}</span>
            {tab.stacked && (
              <span className="uim-tab-flag" aria-label="Stacked Panes">
                {STACK_GLYPH}
              </span>
            )}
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
    </>
  );
}

/** The header's icon, title and close, as a tiled pane and a float draw them; a float adds a minimize. */
function MockHead({
  title,
  close,
  minimize = false,
  icon = TERMINAL_GLYPH,
}: {
  title: string;
  close: boolean;
  minimize?: boolean;
  icon?: string;
}) {
  return (
    <div className="uim-head">
      <span className="uim-icon">
        <span className="uim-icon-glyph">{icon}</span>
      </span>
      <span className="uim-titles">
        <span className="uim-tab-title">
          <span className="uim-title">{title}</span>
        </span>
      </span>
      {minimize && (
        <span className="uim-close uim-minimize" aria-hidden="true">
          {'\u2212'}
        </span>
      )}
      {close && (
        <span className="uim-close" aria-hidden="true">
          ✕
        </span>
      )}
    </div>
  );
}

/**
 * A pane group's header (`.pane-tabs-group`): shared out equally between its
 * members, each share with its own icon, title and ✕; the shown one lit.
 */
function MockGroupHead({ members, shown }: { members: string[]; shown: number }) {
  return (
    <div className="uim-head uim-group-head">
      {members.map((title, i) => (
        <span
          key={title}
          className={i === shown ? 'uim-share uim-share-on' : 'uim-share'}
          data-share={title}
        >
          <span className="uim-icon">
            <span className="uim-icon-glyph">{TERMINAL_GLYPH}</span>
          </span>
          <span className="uim-tab-title">
            <span className="uim-title">{title}</span>
          </span>
          <span className="uim-close" aria-hidden="true">
            ✕
          </span>
        </span>
      ))}
    </div>
  );
}

const runStyle = (run: MockRun): CSSProperties => {
  const hasUnderline = Boolean(run.underline || run.underlineStyle);
  return {
    color: run.color,
    backgroundColor: run.background,
    fontWeight: run.bold ? 'bold' : undefined,
    fontStyle: run.italic ? 'italic' : undefined,
    textDecorationLine:
      hasUnderline && run.strikethrough
        ? 'underline line-through'
        : hasUnderline
          ? 'underline'
          : run.strikethrough
            ? 'line-through'
            : undefined,
    textDecorationStyle: run.underlineStyle === 'curly' ? 'wavy' : run.underlineStyle,
    textDecorationColor: hasUnderline ? run.underlineColor : undefined,
  };
};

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
  const { fold } = pane;
  return {
    '--col': pane.x - 0.5,
    '--row': fold ? fold.row : pane.y - headerRows,
    '--cols': pane.width + 1,
    '--rows': fold ? fold.rows : pane.height + headerRows,
    '--text-cols': pane.width,
    '--text-rows': fold ? fold.rows - 1 : pane.height,
    '--sx': `${slack.beforeX}px`,
    '--sy': `${fold ? 0 : slack.beforeY}px`,
    '--sw': `${slack.extraX}px`,
    '--sh': `${fold ? 0 : slack.extraY}px`,
  } as CSSProperties;
}

/**
 * The landmark a part of the mock is drawn as: its element and name, or a
 * plain unnamed div when the mock is one of many on a page (`plain`), so a
 * page of mocks does not repeat a landmark.
 */
const mark = (plain: boolean, Tag: 'nav' | 'section' | 'footer', label?: string) =>
  plain ? { Tag: 'div' as const, label: undefined } : { Tag, label };

export function MockPane({
  pane,
  slack,
  plain,
  stack,
}: {
  pane: MockPaneSpec;
  slack: Slack;
  plain: boolean;
  /** In a stack, how far back the pane is drawn when folded (`mockStack.ts`): its card is a child then. */
  stack?: number;
}) {
  const { Tag, label } = mark(plain, 'section', `Mock pane ${pane.id}`);
  const step = pane.fold?.step ?? stack;
  // The step back's inset and strength, as the app draws them (PaneLayout).
  const stepLook = step && {
    '--uim-stack-in': `${stackInset(step)}px`,
    '--uim-stack-fade': stackFade(step),
  };
  return (
    <Tag
      className={pane.active ? 'uim-pane uim-pane-on' : 'uim-pane'}
      data-pane-id={pane.id}
      data-stack-step={step}
      data-stack-half={pane.fold?.half}
      aria-label={label}
      style={{ ...paneVars(pane, slack), ...stepLook }}
    >
      {(pane.fold || stack) && <span className="uim-stack-card" aria-hidden="true" />}
      {pane.members ? (
        <MockGroupHead members={pane.members} shown={pane.shown ?? 0} />
      ) : (
        <MockHead title={pane.title} close icon={pane.icon} />
      )}
      <MockText pane={pane} />
    </Tag>
  );
}

/**
 * The cursor's block over its cell, with the character under it. On the grid
 * rather than in its pane, as the app draws it on a layer of its own over
 * every pane: inside the pane's layer it would land a fraction of a pixel off.
 */
export function MockCursor({ pane, slack }: { pane: MockPaneSpec; slack: Slack }) {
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
export function MockStatus({
  hints,
  host,
  session,
  plain,
}: MockScene['status'] & { plain: boolean }) {
  const { Tag } = mark(plain, 'footer');
  return (
    <Tag className="uim-status">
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
    </Tag>
  );
}

function MockFloat({ float: f, plain }: { float: MockScene['floats'][number]; plain: boolean }) {
  const { Tag, label } = mark(plain, 'section', `Mock float ${f.id}`);
  return (
    <Tag
      className="uim-float"
      data-float-id={f.id}
      aria-label={label}
      style={{ '--float-cols': f.cols, '--float-rows': f.rows } as CSSProperties}
    >
      <MockHead title={f.title} close minimize />
    </Tag>
  );
}

export type Slack = { beforeX: number; extraX: number; beforeY: number; extraY: number };
export const NONE: Slack = { beforeX: 0, extraX: 0, beforeY: 0, extraY: 0 };

export function UiMock({
  scene,
  frame,
  cols,
  rows,
  plain = false,
  body,
  children,
}: {
  scene: MockScene;
  frame: { width: number; height: number };
  /** The grid tmux drew, in cells. */
  cols: number;
  rows: number;
  /** One of many mocks on a page: its parts are plain elements, not landmarks. */
  plain?: boolean;
  /** Drawn over the pane area, where the app draws what covers its panes (a drawer, an overlay). */
  body?: ReactNode;
  /** Drawn over the whole mock, where the app draws what floats over the window (a menu, a toast). */
  children?: ReactNode;
}) {
  const tabs = mark(plain, 'nav', 'Mock tabs');
  const { cw, gap, padding } = useThemeCell();
  const tiles = scene.panes.map((p) => ({ ...p, tmuxId: p.id }));
  const slack = gridSlack(tiles, padding, scene.tree);
  const stack = stackSteps(scene.panes);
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
      <tabs.Tag className="uim-tabs" aria-label={tabs.label}>
        <span className="uim-cluster">
          <span className="uim-btn uim-menu" data-bar-button="menu">
            <MenuGlyph />
          </span>
          <span className="uim-btn" data-bar-button="left sidebar">
            <SidebarGlyph side="left" />
          </span>
        </span>
        <MockTabStrip tabs={scene.tabs} />
        <span className="uim-cluster">
          <span className="uim-btn" data-bar-button="right sidebar">
            <SidebarGlyph side="right" />
          </span>
        </span>
      </tabs.Tag>
      <div className="uim-body">
        <div className="uim-grid" style={grid}>
          {scene.panes.map((pane) => (
            <MockPane
              key={pane.id}
              pane={pane}
              slack={slack.panes.get(pane.id) ?? NONE}
              plain={plain}
              stack={stack?.get(pane.id)}
            />
          ))}
          {scene.panes.map((pane) => (
            <MockCursor key={pane.id} pane={pane} slack={slack.panes.get(pane.id) ?? NONE} />
          ))}
        </div>
        {scene.floats.map((f) => (
          <MockFloat key={f.id} float={f} plain={plain} />
        ))}
        {body}
      </div>
      <MockStatus {...scene.status} plain={plain} />
      {children}
    </div>
  );
}
