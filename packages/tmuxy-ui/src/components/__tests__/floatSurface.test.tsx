/**
 * A float is its pane's surface whether it sits centred over the tab or
 * docked to an edge: found by the pane's id, and the place a send's question
 * is drawn. A drawer was neither, so `tmuxy pane send -t` into one waited on
 * a question nobody could see.
 */

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../machines/appContexts';
import { startApp } from '../../test/app';
import { modelPane, modelWindow } from '../../test/model';
import { pid, wid } from '../../test/wire';
import { PANE_SURFACE } from '../../infra/dom/terminalDom';
import type { DrawerDirection } from '../../machines/types/domain';
import { FloatContainer } from '../FloatPane';

const TAB = wid('@1');
const FLOAT = wid('@2');
const USER = pid('%1');
const FLOATING = pid('%2');

/** What `tmuxy pane send -t` hangs on the pane it wants to type into. */
const ASKING = btoa(JSON.stringify({ token: 't', caller: 'claude', keys: ['ls'] }));

beforeAll(() => {
  Element.prototype.getAnimations ??= () => [];
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

function mount(drawer: DrawerDirection | undefined) {
  const actor = startApp({
    context: {
      windows: [
        modelWindow(TAB, 0, { active: true }),
        modelWindow(FLOAT, 1, {
          windowType: 'float',
          floatParent: TAB,
          floatDrawer: drawer ?? null,
        }),
      ],
      panes: [
        modelPane(USER, TAB, { active: true }),
        modelPane(FLOATING, FLOAT, { paneAsk: ASKING }),
      ],
      activeWindowId: TAB,
      activePaneId: USER,
      floatPanes: {
        [FLOATING]: { paneId: FLOATING, parentWindowId: TAB, width: 480, height: 240, drawer },
      },
    },
  });
  render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <FloatContainer queueSlot={null} />
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
}

describe('a float is its pane’s surface, centred or docked', () => {
  it.each([undefined, 'left', 'right', 'top', 'bottom'] as const)(
    'drawer %s: found by its pane id, with the send’s question drawn over its text',
    (drawer) => {
      mount(drawer);
      const surfaces = [...document.querySelectorAll<HTMLElement>(PANE_SURFACE)];
      expect(surfaces.map((el) => el.dataset.paneId)).toEqual([FLOATING]);
      const question = surfaces[0].querySelector(`.float-content [data-pane-ask="${FLOATING}"]`);
      expect(question?.textContent).toContain('claude wants to send ls');
    },
  );
});
