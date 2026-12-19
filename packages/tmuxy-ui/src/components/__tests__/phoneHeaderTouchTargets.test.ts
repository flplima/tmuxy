/**
 * On a phone, `--pane-header-height` scales down with the 80-column cell
 * (12px at 390px, 10px at 320px). Without an expanded transparent hit area,
 * the header's menu, close and minimize buttons are far under a 32px touch
 * target. Desktop buttons keep their exact header-height square.
 */

import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const UI_DIR = resolvePath(fileURLToPath(import.meta.url), '../../..');
const CSS = readFileSync(`${UI_DIR}/styles/pane-header.css`, 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

interface Rule {
  selectors: string[];
  body: string;
}

function parseRules(css: string): Rule[] {
  const rules: Rule[] = [];
  for (const m of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const selectors = m[1]
      .split(',')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    rules.push({ selectors, body: m[2] });
  }
  return rules;
}

function propsFor(rules: Rule[], selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!rule.selectors.includes(selector)) continue;
    for (const m of rule.body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) {
      out[m[1].trim()] = m[2].trim();
    }
  }
  return out;
}

function minPx(value: string | undefined): number {
  if (!value) return 0;
  const maxCall = /max\(\s*([\d.]+)px\b/.exec(value);
  if (maxCall) return Number(maxCall[1]);
  const plain = /^([\d.]+)px$/.exec(value);
  return plain ? Number(plain[1]) : 0;
}

const RULES = parseRules(CSS);

const PHONE_CONTROLS = [
  '.pane-header-icon-menu',
  '.pane-tab-face-menu',
  '.pane-header-close',
  '.pane-header-minimize',
] as const;

describe('phone pane-header touch targets', () => {
  it.each(PHONE_CONTROLS)(
    '%s expands its transparent hit area to at least 32x32px on a phone',
    (control) => {
      const base = propsFor(RULES, `.app-body-phone ${control}`);
      expect(base.position).toBe('relative');

      const hit = propsFor(RULES, `.app-body-phone ${control}::before`);
      expect(hit.content).toBe("''");
      expect(hit.position).toBe('absolute');
      expect(minPx(hit.width)).toBeGreaterThanOrEqual(32);
      expect(minPx(hit.height)).toBeGreaterThanOrEqual(32);
    },
  );

  it('keeps grouped tab button widths inside their box so the tab title stays tappable', () => {
    for (const control of ['.pane-tab-face-menu', '.pane-header-close']) {
      const hit = propsFor(RULES, `.app-body-phone .pane-tab ${control}::before`);
      expect(hit.width).toBe('100%');
    }
  });

  it('does not clip grouped header hit areas on a phone', () => {
    const group = propsFor(RULES, '.app-body-phone .pane-tabs-group');
    expect(group.overflow).toBe('visible');
  });

  it('keeps desktop button boxes equal to --pane-header-height', () => {
    for (const control of ['.pane-header-icon-menu', '.pane-header-close']) {
      const desktop = propsFor(RULES, control);
      expect(desktop.width).toBe('var(--pane-header-height)');
      expect(desktop.height).toBe('var(--pane-header-height)');
    }
  });
});
