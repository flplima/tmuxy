/**
 * Lisa's desk background is a 2x2 checker (`repeating-conic-gradient`). A tile
 * of 4 CSS px is an odd number of device pixels at DPR 1.25, 1.75, 2.25 and
 * 2.75 (5, 7, 9, 11), which splits the two halves into uneven bricks. Each
 * resolution's resolved tile size must span an even integer number of device
 * pixels so every checker square stays uniform.
 */

import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const UI_DIR = resolvePath(fileURLToPath(import.meta.url), '../../../..');
const STYLES = readFileSync(`${UI_DIR}/src/styles.css`, 'utf8');
const LISA = readFileSync(`${UI_DIR}/public/themes/lisa.css`, 'utf8');

function evalPx(expr: string): number {
  const plain = /^([\d.]+)px$/.exec(expr.trim());
  if (plain) return Number(plain[1]);
  const div = /^calc\(\s*([\d.]+)px\s*\/\s*([\d.]+)\s*\)$/.exec(expr.trim());
  if (div) return Number(div[1]) / Number(div[2]);
  throw new Error(`unrecognised CSS length: ${expr}`);
}

function tokenAtDpr(css: string, name: string, dpr: number): string | undefined {
  const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  let value: string | undefined;
  const declRe = new RegExp(`${name}\\s*:\\s*([^;]+);`);
  if (rootMatch) {
    const m = rootMatch[1].match(declRe);
    if (m) value = m[1].trim();
  }
  for (const m of css.matchAll(
    /@media\s*\(\s*resolution:\s*([\d.]+)dppx\s*\)\s*\{\s*:root\s*\{([\s\S]*?)\}\s*\}/g,
  )) {
    if (Math.abs(Number(m[1]) - dpr) < 1e-6) {
      const inner = m[2].match(declRe);
      if (inner) value = inner[1].trim();
    }
  }
  return value;
}

function lisaTileSizes(face: 'light' | 'dark', dpr: number): [number, number] {
  const block = LISA.match(new RegExp(`:root\\.theme-${face}\\s*\\{([\\s\\S]*?)\\n\\}`))![1];
  const bg = block.match(/--window-bg-image\s*:\s*([^;]+);/)![1].trim();
  const afterSlash = bg.split('/')[1]?.trim();
  if (!afterSlash) throw new Error(`missing background-size in --window-bg-image: ${bg}`);
  const resolved = afterSlash.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const val = tokenAtDpr(STYLES, name, dpr);
    if (!val) throw new Error(`unresolved token ${name} at DPR ${dpr}`);
    return val;
  });
  // Split into two length expressions (respecting parentheses inside calc()).
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of resolved) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  const w = evalPx(parts[0]);
  const h = evalPx(parts[1] ?? parts[0]);
  return [w, h];
}

describe('Lisa desk checker tile alignment across device pixel ratios', () => {
  const dprs = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
  const cases = (['light', 'dark'] as const).flatMap((face) =>
    dprs.map((dpr) => [face, dpr] as const),
  );

  it.each(cases)('%s face at DPR %s spans an even integer of device pixels', (face, dpr) => {
    const [w, h] = lisaTileSizes(face, dpr);
    expect(w).toBeCloseTo(h, 6);
    const devPx = w * dpr;
    expect(Math.round(devPx)).toBeCloseTo(devPx, 4);
    expect(Math.round(devPx) % 2).toBe(0);
  });
});
