/**
 * On a phone, `.phone-pty` overrides `--tmuxy-font-size` (~8px at 390px) and
 * `--line-height-terminal` (~13px) so 80 terminal columns fit across the screen.
 * Tab Overview sits inside `.pane-container` (inside `.phone-pty`), so its
 * card headers and pane labels must set explicit mobile sizes rather than
 * inheriting the shrunken terminal cell.
 */

import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const UI_DIR = resolvePath(fileURLToPath(import.meta.url), '../../..');
const RAW_CSS = readFileSync(`${UI_DIR}/styles/tab-overview.css`, 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

interface Rule {
  selectors: string[];
  body: string;
  index: number;
}

function parseRules(css: string, baseIndex = 0): Rule[] {
  const rules: Rule[] = [];
  for (const m of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selectors = m[1]
      .split(',')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    rules.push({ selectors, body: m[2], index: baseIndex + (m.index ?? 0) });
  }
  return rules;
}

function propsFrom(rules: Rule[], selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!rule.selectors.includes(selector)) continue;
    for (const m of rule.body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) {
      out[m[1].trim()] = m[2].trim();
    }
  }
  return out;
}

function lastIndex(rules: Rule[], selector: string): number {
  let idx = -1;
  for (const rule of rules) {
    if (rule.selectors.includes(selector)) idx = rule.index;
  }
  return idx;
}

function pxValue(value: string | undefined): number {
  const match = /^([\d.]+)px$/.exec(value ?? '');
  return match ? Number(match[1]) : 0;
}

function extractNarrowMedia(css: string): { index: number; rules: Rule[] } {
  const match = /@media\s*\(\s*max-width:\s*600px\s*\)\s*\{([\s\S]*?)\n\}/.exec(css);
  if (!match) return { index: -1, rules: [] };
  return { index: match.index, rules: parseRules(match[1], match.index) };
}

const NARROW_MEDIA = extractNarrowMedia(RAW_CSS);
const TOP_LEVEL_CSS = RAW_CSS.replace(/@media[^{]+\{[\s\S]*?\n\}/g, '');
const TOP_RULES = parseRules(TOP_LEVEL_CSS);

describe('phone tab overview legibility', () => {
  it('uses explicit mobile font size, header height, close target and pane label under .app-body-phone', () => {
    const header = propsFrom(TOP_RULES, '.app-body-phone .tab-overview-slot-header');
    expect(header['font-size']).not.toContain('--tmuxy-font-size');
    expect(pxValue(header['font-size'])).toBeGreaterThanOrEqual(12);
    expect(header.height).not.toContain('--line-height-terminal');
    expect(pxValue(header.height)).toBeGreaterThanOrEqual(28);

    const close = propsFrom(TOP_RULES, '.app-body-phone .tab-overview-slot-close');
    expect(pxValue(close.width)).toBeGreaterThanOrEqual(24);
    expect(pxValue(close.height)).toBeGreaterThanOrEqual(24);

    const boxLabel = propsFrom(TOP_RULES, '.app-body-phone .tab-overview-box-label');
    expect(pxValue(boxLabel['font-size'])).toBeGreaterThanOrEqual(11);

    const grid = propsFrom(TOP_RULES, '.app-body-phone .tab-overview-grid');
    expect(grid['grid-template-columns']).toContain('--tab-overview-cols-narrow');
  });

  it('overrides desktop rules inside @media (max-width: 600px) in cascade order', () => {
    expect(NARROW_MEDIA.index).toBeGreaterThan(lastIndex(TOP_RULES, '.tab-overview-slot-header'));
    expect(NARROW_MEDIA.index).toBeGreaterThan(lastIndex(TOP_RULES, '.tab-overview-slot-close'));
    expect(NARROW_MEDIA.index).toBeGreaterThan(lastIndex(TOP_RULES, '.tab-overview-box-label'));

    const header = propsFrom(NARROW_MEDIA.rules, '.tab-overview-slot-header');
    expect(pxValue(header['font-size'])).toBeGreaterThanOrEqual(12);
    expect(pxValue(header.height)).toBeGreaterThanOrEqual(28);

    const close = propsFrom(NARROW_MEDIA.rules, '.tab-overview-slot-close');
    expect(pxValue(close.width)).toBeGreaterThanOrEqual(24);
    expect(pxValue(close.height)).toBeGreaterThanOrEqual(24);

    const boxLabel = propsFrom(NARROW_MEDIA.rules, '.tab-overview-box-label');
    expect(pxValue(boxLabel['font-size'])).toBeGreaterThanOrEqual(11);
  });

  it('keeps desktop sizing and ellipsis truncation intact', () => {
    const desktopHeader = propsFrom(TOP_RULES, '.tab-overview-slot-header');
    expect(desktopHeader['font-size']).toBe('calc(var(--tmuxy-font-size, 15px) * 0.85)');
    expect(desktopHeader.height).toBe('var(--line-height-terminal)');

    const label = propsFrom(TOP_RULES, '.tab-overview-slot-label');
    expect(label['min-width']).toBe('0');
    expect(label.overflow).toBe('hidden');
    expect(label['text-overflow']).toBe('ellipsis');
    expect(label['white-space']).toBe('nowrap');
  });
});
