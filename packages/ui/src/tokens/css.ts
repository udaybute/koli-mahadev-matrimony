import { colorAliases, colors, radii, spacing, typography } from './tokens.js';

const FONT_VAR = {
  display: '"Playfair Display Variable", "Playfair Display", Georgia, serif',
  sans: '"Inter Variable", Inter, system-ui, sans-serif',
  devanagari: '"Noto Sans Devanagari Variable", "Noto Sans Devanagari", system-ui, sans-serif',
} as const;

/** Builds the Tailwind v4 `@theme` block from the token object. */
export function buildThemeCss(): string {
  const lines: string[] = ['@theme {'];
  lines.push('  --color-*: initial;');
  for (const [name, hex] of Object.entries(colors)) lines.push(`  --color-${name}: ${hex};`);
  for (const [alias, target] of Object.entries(colorAliases)) {
    lines.push(`  --color-${alias}: ${colors[target]};`);
  }
  for (const [name, px] of Object.entries(radii)) {
    lines.push(name === 'DEFAULT' ? `  --radius: ${px}px;` : `  --radius-${name}: ${px}px;`);
  }
  lines.push('  --radius-full: 9999px;');
  for (const [name, px] of Object.entries(spacing)) lines.push(`  --spacing-${name}: ${px}px;`);
  lines.push(`  --font-display: ${FONT_VAR.display};`);
  lines.push(`  --font-sans: ${FONT_VAR.sans};`);
  lines.push(`  --font-devanagari: ${FONT_VAR.devanagari};`);
  for (const [name, t] of Object.entries(typography)) {
    lines.push(`  --text-${name}: ${t.size}px;`);
    lines.push(`  --text-${name}--line-height: ${t.lineHeight}px;`);
    lines.push(`  --text-${name}--letter-spacing: ${t.letterSpacing}px;`);
    lines.push(`  --text-${name}--font-weight: ${t.weight};`);
  }
  lines.push('}');
  return lines.join('\n') + '\n';
}
