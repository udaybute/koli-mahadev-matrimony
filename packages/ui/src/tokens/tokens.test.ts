import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';
import { buildThemeCss } from './css.js';
import { colorAliases, colors, radii, spacing, typography } from './tokens.js';

const doc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../../docs/design-system.md'),
  'utf8',
);

function section(startHeading: string, endHeading: string): string {
  const start = doc.indexOf(startHeading);
  const end = doc.indexOf(endHeading);
  expect(start, `${startHeading} not found`).toBeGreaterThan(-1);
  expect(end, `${endHeading} not found`).toBeGreaterThan(start);
  return doc.slice(start, end);
}

const ticks = (s: string): string[] => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
const num = (s: string): number => Number(s.replace('−', '-'));

describe('token parity with docs/design-system.md', () => {
  it('colours (including Stitch aliases) match', () => {
    const rows = section('## 1. Colour tokens', '## 2. Typography')
      .split('\n')
      .filter((l) => l.startsWith('| `'));
    const expected: Record<string, string> = {};
    const aliases: Record<string, string> = {};
    for (const row of rows) {
      const [namesCell, hexCell] = row.split('|').slice(1, 3) as [string, string];
      // Names are separated by "/" and are not always wrapped in backticks (e.g. white).
      const names = namesCell
        .split('/')
        .map((n) => n.replace(/`/g, '').trim())
        .filter(Boolean);
      const hexes = ticks(hexCell).map((h) => h.toUpperCase());
      if (hexes.length === names.length) {
        names.forEach((n, i) => (expected[n] = hexes[i] as string));
      } else {
        expect(hexes.length, `row: ${row}`).toBe(1);
        expected[names[0] as string] = hexes[0] as string;
        names.slice(1).forEach((a) => (aliases[a] = names[0] as string));
      }
    }
    expect(Object.keys(expected).length).toBeGreaterThan(20);
    expect(colors).toEqual(expected);
    expect(colorAliases).toEqual(aliases);
  });

  it('typography matches (desktop rows and mobile counterparts)', () => {
    const rows = section('## 2. Typography', 'Implementation rules')
      .split('\n')
      .filter((l) => l.startsWith('| `'));
    const expected: Record<string, [number, number, number, number]> = {};
    for (const row of rows) {
      const cells = row
        .split('|')
        .slice(1, 7)
        .map((c) => c.trim());
      const [name] = ticks(cells[0] as string);
      const [size, lh] = (cells[2] as string).split('/').map((x) => num(x.trim())) as [
        number,
        number,
      ];
      expected[name as string] = [size, lh, num(cells[3] as string), num(cells[4] as string)];
      const mobile = (cells[5] as string).match(/`([^`]+)`\s+(\d+)\s*\/\s*(\d+),\s*([−-]?[\d.]+)/);
      if (mobile) {
        expected[mobile[1] as string] = [
          num(mobile[2] as string),
          num(mobile[3] as string),
          num(cells[3] as string),
          num(mobile[4] as string),
        ];
      }
    }
    const actual = Object.fromEntries(
      Object.entries(typography).map(([k, t]) => [
        k,
        [t.size, t.lineHeight, t.weight, t.letterSpacing],
      ]),
    );
    expect(actual).toEqual(expected);
  });

  it('radii and spacing match', () => {
    const text = section('## 3. Layout', '## 4. Implementation plan');
    const pairs = (line: string): Record<string, number> =>
      Object.fromEntries(
        ticks(line)
          .map((t) => t.split(' '))
          .map(([k, v]) => [k as string, Number(v)]),
      );
    const spacingLine = text.split('\n').find((l) => l.startsWith('| Spacing rhythm')) as string;
    const radiiLine = text.split('\n').find((l) => l.startsWith('| Radii')) as string;
    const docSpacing = pairs(spacingLine.slice(spacingLine.indexOf('Tokens:')));
    const docRadii = pairs(radiiLine);
    delete docRadii['full'];
    expect(spacing).toEqual(docSpacing);
    expect(radii).toEqual(docRadii);
  });
});

describe('Tailwind v4 token build', () => {
  it('generates the Stitch class names with the exact values', async () => {
    const compiler = await compile(`@tailwind utilities;\n${buildThemeCss()}`);
    const css = compiler.build([
      'bg-primary',
      'text-on-surface-variant',
      'bg-deep-maroon',
      'rounded-lg',
      'rounded',
      'p-gutter-md',
      'text-headline-lg',
      'font-devanagari',
    ]);
    expect(css).toMatch(/--color-primary:\s*#6D1935/i);
    expect(css).toMatch(/background-color:\s*var\(--color-primary\)/);
    expect(css).toMatch(/\.text-on-surface-variant/);
    expect(css).toMatch(/\.bg-deep-maroon/);
    expect(css).toMatch(/--radius-lg:\s*16px/);
    expect(css).toMatch(/--spacing-gutter-md:\s*16px/);
    expect(css).toMatch(/\.p-gutter-md/);
    expect(css).toMatch(/\.text-headline-lg/);
    expect(css).toMatch(/--text-headline-lg--line-height:\s*44px/);
    expect(css).toMatch(/\.font-devanagari/);
  });

  it('removes the default palette so generic colours cannot be used', async () => {
    const compiler = await compile(`@tailwind utilities;\n${buildThemeCss()}`);
    expect(compiler.build(['bg-red-500'])).not.toMatch(/bg-red-500/);
  });
});
