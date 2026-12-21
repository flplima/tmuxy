import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_RESISTANCE,
  neighborSide,
  neighborView,
  releaseBottomSlide,
  trackOffset,
  watchDetachedTouch,
} from '../bottomSlide';
import { SWIPE_SETTLE_MAX_MS, SWIPE_SETTLE_MIN_MS } from '../../../machines/gestures/gestures';

/** The sheet's views as the defaults lay them out, by a short name each. */
const VIEWS = ['menu', 'tree', 'dock'];

describe('neighborSide', () => {
  it('draws the neighbour on the side the finger pulls from', () => {
    expect(neighborSide(-40)).toBe('right');
    expect(neighborSide(40)).toBe('left');
    expect(neighborSide(0)).toBeNull();
  });
});

describe('neighborView', () => {
  it('lays the views out left to right in the area’s order', () => {
    expect(neighborView(VIEWS, 'tree', 'left')).toBe('menu');
    expect(neighborView(VIEWS, 'tree', 'right')).toBe('dock');
    expect(neighborView(VIEWS, 'menu', 'right')).toBe('tree');
    expect(neighborView(VIEWS, 'dock', 'left')).toBe('tree');
  });

  it('follows a reordered area, and has no neighbour for a view it does not hold', () => {
    expect(neighborView(['dock', 'menu'], 'dock', 'right')).toBe('menu');
    expect(neighborView(['dock', 'menu'], 'tree', 'right')).toBeNull();
  });

  it('has nothing past either end', () => {
    expect(neighborView(VIEWS, 'menu', 'left')).toBeNull();
    expect(neighborView(VIEWS, 'dock', 'right')).toBeNull();
  });
});

describe('trackOffset', () => {
  it('follows the finger toward a neighbour, and a third of it past an end', () => {
    expect(trackOffset(VIEWS, 'tree', 90)).toBe(90);
    expect(trackOffset(VIEWS, 'tree', -90)).toBe(-90);
    expect(trackOffset(VIEWS, 'menu', 90)).toBeCloseTo(90 * EDGE_RESISTANCE);
    expect(trackOffset(VIEWS, 'dock', -90)).toBeCloseTo(-90 * EDGE_RESISTANCE);
  });
});

describe('releaseBottomSlide', () => {
  const width = 390;

  it('carries a slide past the commit mark on to the neighbour, a view wide', () => {
    const release = releaseBottomSlide(VIEWS, 'tree', -200, 0, width);
    expect(release).toMatchObject({ next: 'dock', target: -width });
    expect(release.settleMs).toBeGreaterThanOrEqual(SWIPE_SETTLE_MIN_MS);
    expect(release.settleMs).toBeLessThanOrEqual(SWIPE_SETTLE_MAX_MS);
    expect(releaseBottomSlide(VIEWS, 'tree', 200, 0, width)).toMatchObject({
      next: 'menu',
      target: width,
    });
  });

  it('settles a short slide back to rest', () => {
    expect(releaseBottomSlide(VIEWS, 'tree', -30, 0, width)).toMatchObject({
      next: null,
      target: 0,
    });
  });

  it('lets a flick commit however short, on its speed', () => {
    expect(releaseBottomSlide(VIEWS, 'tree', -30, -2, width)).toMatchObject({
      next: 'dock',
      target: -width,
    });
  });

  it('goes back to rest past an end, however far or fast', () => {
    expect(releaseBottomSlide(VIEWS, 'menu', 300, 2, width)).toMatchObject({
      next: null,
      target: 0,
    });
    expect(releaseBottomSlide(VIEWS, 'dock', -300, -2, width)).toMatchObject({
      next: null,
      target: 0,
    });
  });

  it('settles faster the less is left to cover', () => {
    const far = releaseBottomSlide(VIEWS, 'tree', -120, -0.6, width).settleMs;
    const near = releaseBottomSlide(VIEWS, 'tree', -360, -0.6, width).settleMs;
    expect(near).toBeLessThan(far);
  });
});

describe('watchDetachedTouch', () => {
  it('forwards touchmove/touchend/touchcancel only after the target detaches, until stopped', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const onMove = vi.fn();
    const onEnd = vi.fn();
    const stop = watchDetachedTouch(el, onMove, onEnd);

    // While still connected, events bubble normally so the fallback stays quiet.
    el.dispatchEvent(new Event('touchmove'));
    el.dispatchEvent(new Event('touchend'));
    expect(onMove).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();

    // Once detached (e.g. a dock terminal row removed mid-swipe), follow-ups still deliver.
    el.remove();
    el.dispatchEvent(new Event('touchmove'));
    el.dispatchEvent(new Event('touchend'));
    el.dispatchEvent(new Event('touchcancel'));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(2);

    stop();
    el.dispatchEvent(new Event('touchmove'));
    el.dispatchEvent(new Event('touchend'));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(2);
  });
});
