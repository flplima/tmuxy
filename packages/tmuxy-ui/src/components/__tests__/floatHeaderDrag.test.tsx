/**
 * A float's header does not start a tiled-pane drag: pressing it still focuses
 * the float, and dragging past the threshold neither enters drag state nor
 * dispatches DRAG_START.
 */

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../machines/appContexts';
import { startApp } from '../../test/app';
import { modelPane, modelWindow } from '../../test/model';
import { pid, wid } from '../../test/wire';
import { DRAG_THRESHOLD_PX } from '../../domain/tabOverview';
import { PaneHeader } from '../PaneHeader';

const TAB = wid('@0');
const FLOAT = wid('@1');
const TILED = pid('%0');
const FLOATING = pid('%1');

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

function mountHeader(paneId: typeof TILED | typeof FLOATING, isFloat: boolean) {
  const actor = startApp({
    context: {
      windows: [
        modelWindow(TAB, 0, { active: true }),
        modelWindow(FLOAT, 1, { windowType: 'float', floatParent: TAB }),
      ],
      panes: [
        modelPane(TILED, TAB, { active: true }),
        modelPane(FLOATING, FLOAT, { active: false }),
      ],
      activeWindowId: TAB,
      activePaneId: TILED,
      floatPanes: {
        [FLOATING]: { paneId: FLOATING, parentWindowId: TAB, width: 480, height: 240 },
      },
    },
  });
  const sent: Array<{ type: string; [k: string]: unknown }> = [];
  const origSend = actor.send.bind(actor);
  actor.send = ((event: { type: string; [k: string]: unknown }) => {
    sent.push(event);
    return origSend(event as never);
  }) as typeof actor.send;

  const { container } = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <PaneHeader paneId={paneId} isFloat={isFloat} floatFocused={isFloat} />
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  const header = container.querySelector('.pane-header') as HTMLElement;
  return { actor, header, sent };
}

describe('PaneHeader drag on a float', () => {
  it('focuses the float on press but never starts a tiled-pane drag', () => {
    const { actor, header, sent } = mountHeader(FLOATING, true);

    fireEvent.mouseDown(header, { button: 0, clientX: 100, clientY: 20 });
    fireEvent.mouseMove(header, { clientX: 100 + DRAG_THRESHOLD_PX + 20, clientY: 20 });
    fireEvent.mouseUp(header);

    expect(sent.some((e) => e.type === 'SELECT_PANE' && e.paneId === FLOATING)).toBe(true);
    expect(sent.some((e) => e.type === 'DRAG_START')).toBe(false);
    expect(actor.getSnapshot().context.drag).toBeNull();
  });

  it('still starts a tiled-pane drag on a non-float pane header', () => {
    const { header, sent } = mountHeader(TILED, false);

    fireEvent.mouseDown(header, { button: 0, clientX: 100, clientY: 20 });
    fireEvent.mouseMove(header, { clientX: 100 + DRAG_THRESHOLD_PX + 20, clientY: 20 });
    fireEvent.mouseUp(header);

    expect(sent.some((e) => e.type === 'DRAG_START' && e.paneId === TILED)).toBe(true);
  });

  it('ignores drag and double-click on elements nested inside header buttons', () => {
    const { header, sent } = mountHeader(TILED, false);
    const icon = header.querySelector('.pane-header-icon-menu .pane-tab-icon') as HTMLElement;
    expect(icon).not.toBeNull();

    fireEvent.mouseDown(icon, { button: 0, clientX: 12, clientY: 12 });
    fireEvent.mouseMove(icon, { clientX: 12 + DRAG_THRESHOLD_PX + 20, clientY: 12 });
    fireEvent.mouseUp(icon);
    fireEvent.doubleClick(icon);

    expect(sent.some((e) => e.type === 'DRAG_START')).toBe(false);
    expect(sent.some((e) => e.type === 'ZOOM_PANE')).toBe(false);
  });
});
