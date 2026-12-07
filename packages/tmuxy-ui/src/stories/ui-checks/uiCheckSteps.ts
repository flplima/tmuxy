/**
 * The steps every UI check starts with: find the two frames, put a theme
 * face on, wait for its colours to settle.
 */

import { expect, waitFor } from 'storybook/test';
import { storyApp } from '../storyApp';
import type { Roots } from './drawnCompare';
import { terminalFont } from '../gridBox';

/** The two roots, once both have drawn. */
export async function uiCheckRoots(canvasElement: HTMLElement): Promise<Roots> {
  let roots: Roots | null = null;
  await waitFor(
    () => {
      const app = canvasElement.querySelector<HTMLElement>('[data-ui-app]');
      const mock = canvasElement.querySelector<HTMLElement>(
        '[data-ui-mock-frame] > [data-ui-mock]',
      );
      expect(app?.querySelector('.pane-layout-item'), 'the app drew no pane').toBeTruthy();
      expect(mock, 'the mock did not draw').toBeTruthy();
      roots = { app: app!, mock: mock! };
    },
    { timeout: 8000 },
  );
  return roots!;
}

export type Theme = 'default' | 'gruvbox' | 'dracula' | 'charmmy' | 'lisa';

/** Puts a theme face on, and waits for its stylesheet to be the one in force. */
export async function applyTheme(theme: Theme, mode: 'dark' | 'light'): Promise<void> {
  storyApp().send({ type: 'SET_THEME', name: theme });
  storyApp().send({ type: 'SET_THEME_MODE', mode });
  await waitFor(
    () => {
      expect(document.getElementById('tmuxy-theme')?.getAttribute('href')).toBe(
        `/themes/${theme}.css`,
      );
      expect(document.documentElement.classList.contains(`theme-${mode}`)).toBe(true);
    },
    { timeout: 8000 },
  );
  // The face's terminal font arrives after its sheet. Until it has, both
  // sides measure the fallback's cell and agree; the mock measures again
  // first, and a comparison made then catches the app a moment behind.
  await document.fonts.load(terminalFont(), 'M');
  await document.fonts.ready;
}

/** No colour still fading between faces: a comparison reads settled paint. */
export async function transitionsSettled(): Promise<void> {
  await waitFor(
    () =>
      expect(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition && a.playState === 'running'),
      ).toEqual([]),
    { timeout: 5000, interval: 100 },
  );
}
