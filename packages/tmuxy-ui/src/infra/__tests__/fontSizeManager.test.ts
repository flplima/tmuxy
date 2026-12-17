import { afterEach, describe, expect, it } from 'vitest';
import { applyFontSize, rowHeightAt, terminalFontPx } from '../fontSizeManager';
import { loadFontSizePref, loadTerminalFontOffsetPref, saveFontSizePrefs } from '../prefs';

const root = document.documentElement;

describe('the text sizes on the page', () => {
  afterEach(() => {
    root.removeAttribute('style');
    localStorage.clear();
  });

  it('the panes follow the one size until they have their own', () => {
    applyFontSize(17, 0);
    expect(terminalFontPx(root)).toBe(17);
    expect(root.style.getPropertyValue('--tmuxy-terminal-font-size')).toBe('');

    applyFontSize(15, -3);
    expect(terminalFontPx(root)).toBe(12);
    expect(root.style.getPropertyValue('--tmuxy-font-size')).toBe('15px');

    applyFontSize(15, 0);
    expect(terminalFontPx(root)).toBe(15);
  });

  it('both are remembered, and a value no menu could have saved is the default', () => {
    expect([loadFontSizePref(), loadTerminalFontOffsetPref()]).toEqual([15, 0]);
    saveFontSizePrefs(16, -4);
    expect([loadFontSizePref(), loadTerminalFontOffsetPref()]).toEqual([16, -4]);
    localStorage.setItem('tmuxy-terminal-font-offset', '400');
    expect(loadTerminalFontOffsetPref()).toBe(0);
  });

  it('a row grows and shrinks with its text, in whole pixels', () => {
    expect([9, 12, 15, 21].map(rowHeightAt)).toEqual([14, 19, 24, 34]);
  });
});
