/**
 * Single source of truth for design tokens (docs/design-system.md §1-§3).
 * The Tailwind v4 theme (dist/tokens.css) is generated from this file.
 * A test compares it with the design-system document, so the two cannot drift.
 */

/** Canonical colour tokens. */
export const colors = {
  primary: '#6D1935',
  'primary-hover': '#600E2C',
  'on-primary': '#FFF9F1',
  'primary-container': '#FFECEE',
  'on-primary-container': '#3F0018',
  secondary: '#B58A48',
  'on-secondary': '#272522',
  'secondary-container': '#FFEEDB',
  'on-secondary-container': '#291800',
  'gold-text': '#7C571A',
  surface: '#FFF9F1',
  'surface-container-lowest': '#FFFFFF',
  'surface-container-low': '#F6F0E8',
  'surface-container': '#F4E9DF',
  'surface-container-high': '#EBE1D7',
  'on-surface': '#272522',
  'on-surface-variant': '#494643',
  outline: '#7A7672',
  'outline-variant': '#E7E1DC',
  success: '#145128',
  'on-success': '#FFFFFF',
  'success-container': '#E8F5E9',
  'on-success-container': '#00210A',
  error: '#BA1A1A',
  'on-error': '#FFFFFF',
} as const;

/** Alternative names used by the Stitch screens. They resolve to a canonical token. */
export const colorAliases = {
  'deep-maroon': 'primary',
  'maroon-tint': 'primary-container',
  'maroon-deep': 'on-primary-container',
  'antique-gold': 'secondary',
  'gold-tint': 'secondary-container',
  'warm-ivory': 'surface',
  white: 'surface-container-lowest',
  'soft-beige': 'surface-container',
  charcoal: 'on-surface',
} as const satisfies Record<string, keyof typeof colors>;

export const radii = { sm: 6, DEFAULT: 10, md: 12, lg: 16, xl: 24 } as const;

export const spacing = {
  'gutter-xs': 4,
  'gutter-sm': 8,
  'gutter-md': 16,
  'gutter-lg': 24,
  'gutter-xl': 32,
  'section-sm': 40,
  'section-lg': 72,
} as const;

export interface TypeToken {
  family: 'display' | 'sans' | 'devanagari';
  size: number;
  lineHeight: number;
  weight: number;
  letterSpacing: number;
}

export const typography: Record<string, TypeToken> = {
  'display-lg': { family: 'display', size: 52, lineHeight: 60, weight: 600, letterSpacing: -0.5 },
  'display-lg-mobile': {
    family: 'display',
    size: 32,
    lineHeight: 40,
    weight: 600,
    letterSpacing: -0.25,
  },
  'headline-lg': { family: 'display', size: 36, lineHeight: 44, weight: 600, letterSpacing: -0.25 },
  'headline-lg-mobile': {
    family: 'display',
    size: 28,
    lineHeight: 36,
    weight: 600,
    letterSpacing: -0.15,
  },
  'headline-md': { family: 'display', size: 26, lineHeight: 34, weight: 600, letterSpacing: 0 },
  'headline-sm': { family: 'display', size: 20, lineHeight: 28, weight: 600, letterSpacing: 0 },
  'title-lg': { family: 'sans', size: 20, lineHeight: 28, weight: 600, letterSpacing: 0 },
  'title-md': { family: 'sans', size: 16, lineHeight: 24, weight: 600, letterSpacing: 0 },
  'title-sm': { family: 'sans', size: 14, lineHeight: 20, weight: 600, letterSpacing: 0.1 },
  'body-lg': { family: 'sans', size: 18, lineHeight: 28, weight: 400, letterSpacing: 0 },
  'body-md': { family: 'sans', size: 16, lineHeight: 24, weight: 400, letterSpacing: 0 },
  'body-sm': { family: 'sans', size: 14, lineHeight: 20, weight: 400, letterSpacing: 0.1 },
  'label-lg': { family: 'sans', size: 15, lineHeight: 20, weight: 600, letterSpacing: 0.1 },
  'label-md': { family: 'sans', size: 13, lineHeight: 18, weight: 500, letterSpacing: 0.2 },
  'label-sm': { family: 'sans', size: 12, lineHeight: 16, weight: 500, letterSpacing: 0.25 },
  'devanagari-md': {
    family: 'devanagari',
    size: 16,
    lineHeight: 24,
    weight: 500,
    letterSpacing: 0,
  },
  'devanagari-sm': {
    family: 'devanagari',
    size: 14,
    lineHeight: 20,
    weight: 500,
    letterSpacing: 0,
  },
};

export const layout = {
  containerMaxWidth: 1240,
  pageMarginDesktop: 32,
  pageMarginMobile: 16,
  gutterDesktop: 24,
  gutterMobile: 16,
} as const;
