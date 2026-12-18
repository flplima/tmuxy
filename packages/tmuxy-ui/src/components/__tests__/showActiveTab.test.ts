/**
 * The current tab stays in view on the strip: renamed to a longer name, it
 * grows past the strip's end, and its end and its ✕ must be scrolled back
 * in, as a switch to it does.
 *
 * jsdom lays nothing out, so the boxes and the ResizeObserver are stand-ins.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useShowActiveTab } from '../windowTabState';
import { wid } from '../../test/wire';

const W = wid('@2');

let observed: Array<{ target: Element; fire: () => void }> = [];
const RealResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
  observed = [];
  globalThis.ResizeObserver = class {
    constructor(private callback: () => void) {}
    observe(target: Element) {
      observed.push({ target, fire: () => this.callback() });
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  globalThis.ResizeObserver = RealResizeObserver;
  vi.restoreAllMocks();
});

const rect = (left: number, right: number) => ({ left, right }) as DOMRect;

describe('useShowActiveTab', () => {
  it('scrolls the current tab back into view when a rename widens it past the strip', () => {
    const list = document.createElement('div');
    const tab = document.createElement('div');
    tab.className = 'tab-name';
    tab.dataset.windowId = W;
    list.append(tab);
    Object.defineProperty(list, 'scrollWidth', { value: 1200 });
    Object.defineProperty(list, 'clientWidth', { value: 1000 });
    list.getBoundingClientRect = () => rect(0, 1000);
    const scrollTo = vi.fn();
    list.scrollTo = scrollTo as typeof list.scrollTo;

    // In view when the strip settles.
    let tabBox = rect(800, 950);
    tab.getBoundingClientRect = () => tabBox;
    renderHook(() => useShowActiveTab({ current: list }, W, false, 2));
    scrollTo.mockClear();

    // Renamed: the tab now ends 80px past the strip.
    tabBox = rect(800, 1080);
    for (const o of observed.filter((o) => o.target === tab)) o.fire();

    expect(scrollTo).toHaveBeenCalledWith({ left: 80, behavior: 'auto' });
  });
});
