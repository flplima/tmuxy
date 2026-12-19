import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pid } from '../../../test/wire';
import {
  focusKeyboardInput,
  getMobileInput,
  markKeyboardTarget,
  setKeyboardInputTarget,
  setupMobileKeyboard,
} from '../mobileKeyboard';

const cleanups: Array<() => void> = [];

function register(handler: (text: string, paneId: string | null) => void) {
  const cleanup = setupMobileKeyboard(handler);
  cleanups.push(cleanup);
  return cleanup;
}

function insertText(text: string, inputType = 'insertText', data: string | null = text) {
  const input = getMobileInput();
  expect(input).not.toBeNull();
  if (!input) return;
  input.value = text;
  input.dispatchEvent(
    new InputEvent('input', {
      bubbles: true,
      data,
      inputType,
    }),
  );
}

describe('mobileKeyboard handler ownership', () => {
  beforeEach(() => {
    cleanups.length = 0;
    const input = getMobileInput();
    if (input) {
      input.value = '';
      input.blur();
    }
  });

  afterEach(() => {
    for (let index = cleanups.length - 1; index >= 0; index -= 1) cleanups[index]();
  });

  it('keeps the newest handler when an older owner cleans up', () => {
    const first = vi.fn();
    const second = vi.fn();
    const cleanupFirst = register(first);
    register(second);
    focusKeyboardInput(pid('%9'));

    cleanupFirst();
    insertText('한');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledWith('한', pid('%9'));
  });

  it('stops forwarding and blurs the input when the current owner cleans up', () => {
    const handler = vi.fn();
    const cleanup = register(handler);
    focusKeyboardInput(pid('%3'));

    cleanup();
    insertText('x');

    expect(handler).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(getMobileInput());
  });

  it('does not leak a previous pane target into the next owner', () => {
    const cleanupFirst = register(vi.fn());
    setKeyboardInputTarget(pid('%3'));
    cleanupFirst();
    const second = vi.fn();
    register(second);

    insertText('n');

    expect(second).toHaveBeenCalledWith('n', null);
  });
});

describe('keyboard target mark', () => {
  it('says where keys go on the input, set before or after it exists', () => {
    markKeyboardTarget('%4');
    register(() => {});
    expect(getMobileInput()?.dataset.keyboardTarget).toBe('%4');
    markKeyboardTarget('left-sidebar');
    expect(getMobileInput()?.dataset.keyboardTarget).toBe('left-sidebar');
  });
});

describe('the hidden input', () => {
  it.each([
    ['insertReplacementText', '听写完成'],
    ['insertReplacementText', null],
    ['insertText', null],
  ] as const)('forwards confirmed %s with data %s once', (inputType, data) => {
    const handler = vi.fn();
    const cleanup = setupMobileKeyboard(handler);
    try {
      focusKeyboardInput(pid('%3'));
      insertText('听写完成', inputType, data);
      expect(handler).toHaveBeenCalledExactlyOnceWith('听写完成', pid('%3'));
    } finally {
      cleanup();
    }
  });

  it('is 16px or more, the size iOS types into without zooming the page', () => {
    const cleanup = setupMobileKeyboard(() => {});
    const input = getMobileInput();
    expect(input).not.toBeNull();
    expect(parseFloat(getComputedStyle(input!).fontSize)).toBeGreaterThanOrEqual(16);
    cleanup();
  });

  it('carries an accessible name that tracks the active pane', () => {
    const cleanup = setupMobileKeyboard(() => {});
    const input = getMobileInput()!;
    expect(input.getAttribute('aria-label')).toBe('Terminal input');

    setKeyboardInputTarget(pid('%3'));
    expect(input.getAttribute('aria-label')).toBe('Terminal input, pane %3');

    setKeyboardInputTarget(null);
    expect(input.getAttribute('aria-label')).toBe('Terminal input');

    setKeyboardInputTarget(pid('%7'));
    cleanup();
    expect(input.getAttribute('aria-label')).toBe('Terminal input');
  });
});
