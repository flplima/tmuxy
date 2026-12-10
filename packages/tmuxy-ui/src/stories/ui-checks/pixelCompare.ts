/**
 * The app and the mock compared pixel by pixel: the share of their frames'
 * pixels that differ by more than `CHANNEL_TOLERANCE` in any channel, held
 * to a budget per story. A play function cannot take a screenshot, so the
 * story probe (`scripts/probe-stories.mjs`) lends it one: it exposes
 * `__probeScreenshot`, a PNG of a region of the page. Where nothing lends
 * one (Storybook in a browser), there is no share to hold, and the
 * comparisons by box, paint and text (`drawnCompare.ts`) are the check.
 */

import type { Roots } from './drawnCompare';
import { headersAhead } from './aheadOfApp';

declare global {
  interface Window {
    /** A PNG of the page's region, base64: the story probe's screenshot. */
    __probeScreenshot?: (clip: {
      x: number;
      y: number;
      width: number;
      height: number;
    }) => Promise<string>;
  }
}

/**
 * How far a channel may stray (of 255) before the pixel counts: past the
 * grey a glyph's edge takes when the same text is drawn a fraction of a
 * pixel apart, well short of any colour or weight the eye tells apart.
 */
export const CHANNEL_TOLERANCE = 32;

/**
 * The cursor blinks (`SmoothCursor.css`) and the mock's block does not: the
 * app's is held on, where its blink starts, while the pixels are read.
 */
function holdCursorOn(): void {
  for (const a of document.getAnimations()) {
    if (a instanceof CSSAnimation && a.animationName === 'smooth-cursor-blink') {
      a.pause();
      a.currentTime = 0;
    }
  }
}

const nextPaint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

async function pixels(shoot: NonNullable<Window['__probeScreenshot']>, el: Element, size: DOMRect) {
  const r = el.getBoundingClientRect();
  const clip = {
    x: Math.round(r.left),
    y: Math.round(r.top),
    width: size.width,
    height: size.height,
  };
  const png = Uint8Array.from(atob(await shoot(clip)), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d canvas to read the screenshot');
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** The size both frames are read at: the mock's, in whole pixels. */
function frameSize(roots: Roots): DOMRect {
  const r = roots.mock.getBoundingClientRect();
  return new DOMRect(0, 0, Math.floor(r.width), Math.floor(r.height));
}

/**
 * The pixels left out, one byte each over the frame: every pane header's
 * strip, the app's and the mock's, while `aheadOfApp.ts` lists a difference
 * the mock draws there on purpose. Every whole pixel a header touches is out;
 * with no entry left, nothing is.
 */
function headerMask(roots: Roots, size: DOMRect): Uint8Array {
  const mask = new Uint8Array(size.width * size.height);
  if (!headersAhead()) return mask;
  const strips = (root: Element, selector: string) => {
    const o = root.getBoundingClientRect();
    return [...root.querySelectorAll(selector)].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left - o.left,
        y: r.top - o.top,
        right: r.right - o.left,
        bottom: r.bottom - o.top,
      };
    });
  };
  const all = [...strips(roots.app, '.pane-header'), ...strips(roots.mock, '.uim-head')];
  for (const b of all) {
    const [x0, y0] = [Math.max(0, Math.floor(b.x)), Math.max(0, Math.floor(b.y))];
    const [x1, y1] = [
      Math.min(size.width, Math.ceil(b.right)),
      Math.min(size.height, Math.ceil(b.bottom)),
    ];
    for (let y = y0; y < y1; y++)
      mask.fill(1, y * size.width + x0, y * size.width + Math.max(x0, x1));
  }
  return mask;
}

/** The share of the frame's pixels the check leaves out (`headerMask`). */
export function maskedShare(roots: Roots): number {
  const mask = headerMask(roots, frameSize(roots));
  return mask.reduce((n, v) => n + v, 0) / mask.length;
}

/**
 * The share of the frames' pixels that differ, of those not left out
 * (`headerMask`), or null where no screenshot is lent.
 */
export async function differingShare(roots: Roots): Promise<number | null> {
  const shoot = window.__probeScreenshot;
  if (!shoot) return null;
  holdCursorOn();
  await nextPaint();
  const size = frameSize(roots);
  const mask = headerMask(roots, size);
  const app = await pixels(shoot, roots.app, size);
  const mock = await pixels(shoot, roots.mock, size);
  if (app.width !== size.width || mock.width !== size.width) {
    throw new Error('the screenshot is not one pixel per CSS pixel: the header mask would miss');
  }
  let [differ, counted] = [0, 0];
  for (let i = 0; i < app.data.length; i += 4) {
    if (mask[i / 4]) continue;
    counted++;
    for (let c = 0; c < 3; c++) {
      if (Math.abs(app.data[i + c] - mock.data[i + c]) > CHANNEL_TOLERANCE) {
        differ++;
        break;
      }
    }
  }
  return differ / counted;
}
