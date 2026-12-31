import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitScale, glyphFit, needsMeasure, tilesInRuns } from '../glyphFit';

describe('fitScale', () => {
  it('leaves glyphs that fit their cell alone, within tolerance', () => {
    expect(fitScale(1)).toBeNull();
    expect(fitScale(0.98)).toBeNull();
    expect(fitScale(1.1)).toBeNull();
  });

  it('shrinks a fat glyph into one cell', () => {
    expect(fitScale(1.6)).toBeCloseTo(1 / 1.6, 6);
    expect(fitScale(2)).toBe(0.5);
  });
});

describe('glyphs that tile in runs', () => {
  it('are the braille patterns and box drawing, not other symbols', () => {
    expect(tilesInRuns('⣿')).toBe(true);
    expect(tilesInRuns('\u2800')).toBe(true);
    expect(tilesInRuns('─')).toBe(true);
    expect(tilesInRuns('╬')).toBe(true);
    expect(tilesInRuns('⎿')).toBe(false);
    expect(tilesInRuns('a')).toBe(false);
  });

  it('are shrunk when only a little wide, because the overshoot adds up along a run', () => {
    // Braille measures 1.11 cells in the fallback font: 60 of them end 6.7 cells late.
    expect(fitScale(1.11)).toBeNull();
    expect(fitScale(1.11, true)).toBeCloseTo(1 / 1.11, 6);
    expect(fitScale(1, true)).toBeNull();
    expect(fitScale(1.01, true)).toBeNull();
  });
});

describe('needsMeasure', () => {
  it("skips ASCII, which is the font's own and the hot path", () => {
    expect(needsMeasure('a')).toBe(false);
    expect(needsMeasure('~')).toBe(false);
    expect(needsMeasure('')).toBe(false);
  });

  it('considers everything else, because everything else can come from a fallback font', () => {
    expect(needsMeasure('❯')).toBe(true);
    expect(needsMeasure('⎿')).toBe(true);
    // Latin Extended looks ordinary and is exactly where a fallback hides.
    expect(needsMeasure('é')).toBe(true);
    expect(needsMeasure('ơ')).toBe(true);
    expect(needsMeasure('ș')).toBe(true);
  });
});

describe('glyphFit', () => {
  it('returns null without layout (jsdom) rather than caching a bogus ratio', () => {
    expect(glyphFit('⎿')).toBeNull();
    expect(glyphFit('a')).toBeNull();
  });
});

describe('glyphFit with settled fonts and ink the canvas cannot answer for', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'fonts');
    vi.resetModules();
  });

  it('measures the glyph once and never asks everything to redraw by itself', async () => {
    // Fonts have settled (`ready` is resolved, nothing is loading) and the
    // face covering the glyph is not among them, so `check` stays false.
    const load = vi.fn(() => Promise.resolve([]));
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        status: 'loaded',
        ready: Promise.resolve(),
        check: () => false,
        load,
        addEventListener: () => {},
      },
    });
    // A one-cell advance: not fat on its own, so only the ink could say more.
    const layout = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 100 } as DOMRect);
    vi.resetModules();
    const fit = await import('../glyphFit');
    const redraw = vi.fn();
    fit.subscribeGlyphFit(redraw);

    for (let render = 0; render < 5; render++) {
      for (let cell = 0; cell < 50; cell++) expect(fit.glyphFit('●')).toBeNull();
      await Promise.resolve();
    }

    // Two layout reads for the one probe — not two per cell per render.
    expect(layout).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
    // The regression: a resolved `fonts.ready` cleared the cache and told every
    // terminal to redraw, which measured again and asked again, without end.
    expect(redraw).not.toHaveBeenCalled();
  });
});

describe('glyphFit in an engine that fires no `loadingdone`', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'fonts');
    vi.resetModules();
  });

  /** Fonts in the test's hands: `status` and `check` as set, no event ever. */
  async function withFonts(fonts: { faces: Partial<FontFace>[]; check: boolean; stuck?: boolean }) {
    const face = {} as FontFace;
    const load = vi.fn(() => Promise.resolve([face]));
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        get status() {
          return fonts.stuck || fonts.faces.some((f) => f.status === 'loading')
            ? 'loading'
            : 'loaded';
        },
        // Already resolved while a later load is on its way, as WebKit's is.
        ready: Promise.resolve(),
        [Symbol.iterator]: () => fonts.faces[Symbol.iterator](),
        check: () => fonts.check,
        load,
        addEventListener: () => {},
      },
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 100,
    } as DOMRect);
    vi.resetModules();
    const fit = await import('../glyphFit');
    const redraw = vi.fn();
    fit.subscribeGlyphFit(redraw);
    return { fit, load, redraw };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('asks for a redraw once when the face that was loading is here', async () => {
    let arrive = () => {};
    const face = {
      status: 'loading' as FontFaceLoadStatus,
      loaded: new Promise<FontFace>((resolve) => (arrive = () => resolve({} as FontFace))),
    };
    const { fit, redraw } = await withFonts({ faces: [face], check: true });
    for (let i = 0; i < 50; i++) expect(fit.glyphFit('●')).toBeNull();
    await settle();
    expect(redraw).not.toHaveBeenCalled();
    face.status = 'loaded';
    arrive();
    await settle();
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it('asks for a redraw once for a face it had to ask for, even if the canvas still refuses it', async () => {
    const { fit, load, redraw } = await withFonts({ faces: [], check: false });
    for (let render = 0; render < 5; render++) {
      expect(fit.glyphFit('●')).toBeNull();
      await settle();
    }
    expect(load).toHaveBeenCalledTimes(1);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it('stops asking for redraws in an engine that says `loading` forever', async () => {
    const { fit, redraw } = await withFonts({ faces: [], check: true, stuck: true });
    vi.useFakeTimers();
    const render = async (times: number) => {
      for (let i = 0; i < times; i++) {
        fit.glyphFit('●');
        await vi.advanceTimersByTimeAsync(200);
      }
    };
    await render(10);
    expect(redraw).toHaveBeenCalled();
    redraw.mockClear();
    await render(10);
    vi.useRealTimers();
    expect(redraw).not.toHaveBeenCalled();
  });
});
