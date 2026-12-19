import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { isOpenableUrl, safeHref } from '../openUrl';
import cases from './openableUrlCases.gen.json';

/**
 * A pane prints the URL, so the anchor's own `href` is a
 * scheme an attacker picks. Only the left-click path went through
 * `openExternalUrl`; middle-click, Ctrl/Cmd-click, "Open in new tab", "Copy
 * link" and dragging to the address bar all use the attribute directly.
 */
describe('safeHref', () => {
  it('carries the schemes a link is allowed to open', () => {
    expect(safeHref('https://example.com/x')).toBe('https://example.com/x');
    expect(safeHref('http://example.com')).toBe('http://example.com');
    expect(safeHref('mailto:someone@example.com')).toBe('mailto:someone@example.com');
    expect(safeHref('HtTpS://example.com/MixedCase')).toBe('HtTpS://example.com/MixedCase');
    expect(safeHref('MaIlTo:user@example.com')).toBe('MaIlTo:user@example.com');
    expect(safeHref('https://例え.jp/café')).toBe('https://例え.jp/café');
  });

  it('carries no href for a scheme a pane must not hand the browser', () => {
    for (const url of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'vbscript:msgbox(1)',
      'VbScRiPt:msgbox(1)',
      'file:///Users/tester/.ssh/id_ed25519',
      'FILE:///etc/passwd',
      'data:text/html,<script>alert(1)</script>',
      'DATA:text/html;base64,PHNjcmlwdD4=',
      'blob:https://example.com/abc',
      'vscode://file/etc/passwd',
      'tmuxyimg://localhost/1/0',
      '//example.com/protocol-relative',
      '///etc/passwd',
      '  javascript:alert(1)',
      '\t\n\rjavascript:alert(1)',
      '\u0000https://example.com',
      '\u001fhttps://example.com',
      'java\u0009script:alert(1)',
      'java\u000ascript:alert(1)',
      'https://example.com/a\u0000b',
      'https://example.com/a\u007fb',
      'https://example.com/a\u0085b',
      'https://example.com/a\u00a0b',
      'https://example.com/a\u2003b',
      'https://example.com/a b',
      'https\uff1a//example.com',
    ]) {
      expect(safeHref(url), url).toBeUndefined();
    }
  });

  it('agrees with what openExternalUrl will act on', () => {
    for (const url of ['https://example.com', 'javascript:alert(1)', 'file:///etc/passwd']) {
      expect(safeHref(url) !== undefined).toBe(isOpenableUrl(url));
    }
  });

  it('never accepts disallowed schemes regardless of casing, leading whitespace, or control chars', () => {
    const dangerousScheme = fc.constantFrom(
      'javascript:',
      'vbscript:',
      'data:',
      'file:',
      'blob:',
      'about:',
      'ftp:',
      'ssh:',
      'git:',
      'vscode:',
      '//',
    );
    const randomCase = (s: string) =>
      fc
        .array(fc.boolean(), { minLength: s.length, maxLength: s.length })
        .map((flags) =>
          Array.from(s, (ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase())).join(''),
        );
    const prefix = fc.stringOf(
      fc.constantFrom('', ' ', '\t', '\n', '\r', '\u0000', '\u001f', '\u00a0'),
      {
        maxLength: 4,
      },
    );
    const suffix = fc.string({ maxLength: 32 });

    fc.assert(
      fc.property(prefix, dangerousScheme.chain(randomCase), suffix, (lead, scheme, tail) => {
        expect(safeHref(`${lead}${scheme}${tail}`)).toBeUndefined();
      }),
      { numRuns: 300 },
    );
  });

  it('only accepts http(s) or mailto without controls, whitespace, or forbidden URL chars', () => {
    fc.assert(
      fc.property(fc.fullUnicodeString({ maxLength: 64 }), (raw) => {
        const href = safeHref(raw);
        expect(href !== undefined).toBe(isOpenableUrl(raw));
        if (href !== undefined) {
          const trimmed = href.trim();
          expect(/^(?:https?:\/\/|mailto:)/i.test(trimmed)).toBe(true);
          expect(/[\p{Cc}\p{White_Space}<>"'`\\^{}|]/u.test(trimmed)).toBe(false);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe('isOpenableUrl', () => {
  // The desktop opens a link only when core's is_openable_url agrees, so the
  // client offers exactly the links core would open.
  it.each(cases as [string, boolean][])('%j is openable: %s, as core decides', (url, openable) => {
    expect(isOpenableUrl(url)).toBe(openable);
  });
});
