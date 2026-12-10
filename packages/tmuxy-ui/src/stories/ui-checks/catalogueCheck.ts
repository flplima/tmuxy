/**
 * What the `Every motion` page's stories hold each demo to, read off the
 * rendered page: the steps its loop was built with, each motion on a step of
 * its demo, and the mono font on every piece of its text.
 */

import { DEMOS } from './motionList';
import { stepMs } from './motionEntry';

/** What each demo's figure says its loop was built with, against the steps its entry lists. */
export function stepsOff(canvasElement: HTMLElement): string[] {
  return DEMOS.flatMap((demo) => {
    const figure = canvasElement.querySelector(`[data-motion-demo="${demo.id}"]`);
    const built = figure?.getAttribute('data-steps');
    const listed = demo.steps.map((s) => `${s.label} ${stepMs(s)}`).join('|');
    return built === listed
      ? []
      : [`${demo.name}: the loop plays "${built}", the page lists "${listed}"`];
  });
}

/** Each motion's timing, against the step of its demo that plays it, and its anchor there. */
export function motionsOff(canvasElement: HTMLElement): string[] {
  return DEMOS.flatMap((demo) =>
    demo.motions.flatMap((m) => {
      const step = demo.steps.find((s) => s.motion === m.id);
      const anchor = canvasElement.querySelector(`#motion-${m.id}`);
      const inDemo = anchor?.closest('section')?.querySelector(`[data-motion-demo="${demo.id}"]`);
      return [
        ...(step?.timing.duration === m.timing.duration
          ? []
          : [
              `${m.name}: its demo plays it for ${step?.timing.duration}ms, its timing ${m.timing.duration}ms`,
            ]),
        ...(inDemo ? [] : [`${m.name}: #motion-${m.id} is not on the demo that plays it`]),
      ];
    }),
  );
}

const MONO = 'FiraCode Nerd Font';

/**
 * Every piece of text in a demo's mock, not in the mono font or in a face of
 * it that has not loaded. The pane header's ✕ is left out: it is the
 * browser's control font on purpose, as the app's button is (`uiMock.css`).
 */
export function fontsOff(canvasElement: HTMLElement): string[] {
  const texts = [...canvasElement.querySelectorAll<HTMLElement>('[data-motion-demo] .uim *')]
    .filter((el) => !el.closest('.uim-close'))
    .filter((el) =>
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()),
    );
  const off = texts.flatMap((el) => {
    const s = getComputedStyle(el);
    const family = s.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const what = `${el.closest('[data-motion-demo]')?.getAttribute('data-motion-demo')} ${el.className || el.tagName} "${el.textContent?.trim().slice(0, 12)}"`;
    if (family !== MONO) return [`${what}: ${family}`];
    return document.fonts.check(`${s.fontWeight} ${s.fontSize} "${MONO}"`)
      ? []
      : [`${what}: ${MONO} ${s.fontWeight} not loaded`];
  });
  // The docs page sets its sans font on every div and span but those under `sb-unstyled`.
  const styled = [...canvasElement.querySelectorAll('[data-motion-demo]:not(.sb-unstyled)')].map(
    (f) => `${f.getAttribute('data-motion-demo')}: the docs page's typography reaches it`,
  );
  return texts.length ? [...new Set(off), ...styled] : ['no text in any demo'];
}
