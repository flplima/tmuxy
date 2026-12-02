import { describe, expect, it, vi } from 'vitest';
import {
  evaluateWhen,
  MAX_MATCH_INPUT,
  MAX_REGEX_LENGTH,
  parseWhen,
  safeRegex,
  truthy,
  type WhenContext,
} from '../when';

const CONTEXT: WhenContext = {
  platform: 'macos',
  desktop: 'true',
  web: 'false',
  'pane.command': 'nvim',
  'pane.path': '/home/me/src/tmuxy',
  'pane.zoomed': 'false',
  'tab.panes': '3',
  'tab.name': 'my tab',
  'option.cursor-blink': 'off',
  'option.zero': '0',
  'option.empty': '',
  'plugin.notes': 'true',
};

const when = (expr: string | undefined) => evaluateWhen(expr, CONTEXT);

describe('when', () => {
  it('holds always when empty or absent', () => {
    expect(when(undefined)).toBe(true);
    expect(when('')).toBe(true);
    expect(when('   ')).toBe(true);
  });

  it('reads a bare key as set and not empty, 0, off or false', () => {
    expect(when('desktop')).toBe(true);
    expect(when('plugin.notes')).toBe(true);
    for (const key of ['web', 'pane.zoomed', 'option.cursor-blink', 'option.zero', 'option.empty'])
      expect(when(key)).toBe(false);
    expect(when('plugin.missing')).toBe(false);
    expect(truthy(' OFF ')).toBe(false);
    expect(truthy('False')).toBe(false);
    expect(truthy('yes')).toBe(true);
  });

  it('compares with == and !=, a missing key as empty', () => {
    expect(when('platform == macos')).toBe(true);
    expect(when('platform != macos')).toBe(false);
    expect(when('platform==linux')).toBe(false);
    expect(when('tab.panes == 3')).toBe(true);
    expect(when("tab.name == 'my tab'")).toBe(true);
    expect(when('tab.name == "my tab"')).toBe(true);
    expect(when('missing == ""')).toBe(true);
    expect(when('missing != x')).toBe(true);
  });

  it('matches =~ against a regex, quoted, bare or between slashes with flags', () => {
    expect(when('pane.command =~ /^n?vim$/')).toBe(true);
    expect(when('pane.command =~ /^VIM$/i')).toBe(false);
    expect(when('pane.command =~ /^NVIM$/i')).toBe(true);
    expect(when("pane.path =~ 'src/tmuxy$'")).toBe(true);
    expect(when('pane.command =~ vim')).toBe(true);
    expect(when('pane.path =~ /\\/src\\//')).toBe(true);
    expect(when('missing =~ /^$/')).toBe(true);
  });

  it('combines with !, && and ||, && binding tighter, and parentheses', () => {
    expect(when('!web')).toBe(true);
    expect(when('!!desktop')).toBe(true);
    expect(when('desktop && platform == macos')).toBe(true);
    expect(when('desktop && web')).toBe(false);
    expect(when('web || desktop')).toBe(true);
    expect(when('web && desktop || plugin.notes')).toBe(true);
    expect(when('web && (desktop || plugin.notes)')).toBe(false);
    expect(when('!(web || pane.zoomed) && tab.panes != 1')).toBe(true);
    expect(when('! ( platform == linux )')).toBe(true);
  });

  it('never holds an expression that does not parse, and reports why', () => {
    const malformed = [
      '&&',
      'desktop &&',
      '|| web',
      '(desktop',
      'desktop)',
      'platform ==',
      'platform = macos',
      "tab.name == 'my tab",
      'pane.command =~ /vim',
      'desktop web',
      '!',
      '()',
      '9lives',
      'desktop & web',
      'desktop | web',
    ];
    for (const expr of malformed) {
      const report = vi.fn();
      expect(evaluateWhen(expr, CONTEXT, report), expr).toBe(false);
      expect(report, expr).toHaveBeenCalledWith(expect.stringContaining(`when "${expr}"`));
      expect(parseWhen(expr).ok, expr).toBe(false);
    }
  });

  it('a negated malformed expression is still false, not true', () => {
    expect(when('!(desktop')).toBe(false);
  });

  it('matches nothing with a regex that is invalid, too long or nests quantifiers', () => {
    expect(when('pane.command =~ /(/')).toBe(false);
    expect(when('pane.command =~ /[/')).toBe(false);
    expect(when('pane.command =~ /vim/g')).toBe(false);
    expect(safeRegex('a'.repeat(MAX_REGEX_LENGTH + 1))).toBeNull();
    expect(safeRegex('a'.repeat(MAX_REGEX_LENGTH))).not.toBeNull();
    for (const evil of ['(a+)+$', '(.*)*x', '(x|y+){2,}', '(a*)+b'])
      expect(safeRegex(evil), evil).toBeNull();
    // A regex that is fine, over a value longer than the cap, matches nothing.
    const long: WhenContext = { 'pane.path': 'x'.repeat(MAX_MATCH_INPUT + 1) };
    expect(evaluateWhen('pane.path =~ x', long)).toBe(false);
  });

  it('runs a pathological pattern on a hostile value fast, as false', () => {
    const hostile: WhenContext = { 'pane.command': `${'a'.repeat(40)}!` };
    const started = performance.now();
    expect(evaluateWhen('pane.command =~ /^(a+)+$/', hostile)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
