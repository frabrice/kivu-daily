/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Kivu OS semantic tokens - values live in src/index.css (:root / .dark).
        canvas: 'rgb(var(--c-canvas) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--c-surface-1) / <alpha-value>)',
          2: 'rgb(var(--c-surface-2) / <alpha-value>)',
          3: 'rgb(var(--c-surface-3) / <alpha-value>)',
        },
        inset: 'rgb(var(--c-inset) / <alpha-value>)',
        hover: 'rgb(var(--c-hover) / <alpha-value>)',
        line: {
          DEFAULT: 'rgb(var(--c-line) / <alpha-value>)',
          muted: 'rgb(var(--c-line-muted) / <alpha-value>)',
          strong: 'rgb(var(--c-line-strong) / <alpha-value>)',
        },
        fg: {
          DEFAULT: 'rgb(var(--c-fg) / <alpha-value>)',
          muted: 'rgb(var(--c-fg-muted) / <alpha-value>)',
          subtle: 'rgb(var(--c-fg-subtle) / <alpha-value>)',
          onaccent: 'rgb(var(--c-fg-onaccent) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--c-accent) / <alpha-value>)',
          fg: 'rgb(var(--c-accent-fg) / <alpha-value>)',
          muted: 'rgb(var(--c-accent) / 0.12)',
        },
        link: 'rgb(var(--c-link) / <alpha-value>)',
        success: { DEFAULT: 'rgb(var(--c-success) / <alpha-value>)', muted: 'rgb(var(--c-success) / 0.14)' },
        attention: { DEFAULT: 'rgb(var(--c-attention) / <alpha-value>)', muted: 'rgb(var(--c-attention) / 0.16)' },
        danger: { DEFAULT: 'rgb(var(--c-danger) / <alpha-value>)', muted: 'rgb(var(--c-danger) / 0.14)' },
        done: { DEFAULT: 'rgb(var(--c-done) / <alpha-value>)', muted: 'rgb(var(--c-done) / 0.14)' },
        navy: {
          DEFAULT: '#17263A',
          50: '#eef1f4',
          100: '#d7dee5',
          200: '#aebcc9',
          300: '#8699ad',
          400: '#5d7791',
          500: '#3d5670',
          600: '#243b52',
          700: '#1d2f43',
          800: '#14233A',
          900: '#0f1926',
          950: '#0a1119',
        },
        brand: {
          // The Kivu Ride app's green (public/ui-screens).
          DEFAULT: '#517A4F',
          50: '#F3F7F2',
          100: '#EDF3EC',
          200: '#DDE8DA',
          300: '#9DCB99',
          400: '#6FA36B',
          500: '#517A4F',
          600: '#3E6340',
          700: '#344F33',
          800: '#2A3F29',
          900: '#213120',
        },
        positive: {
          DEFAULT: '#4F7B3E',
          50: '#f1f7ed',
          100: '#dcebd1',
          200: '#bcd8a8',
          300: '#96c078',
          400: '#71a352',
          500: '#4F7B3E',
          600: '#3f6231',
          700: '#334f28',
          800: '#2a4021',
          900: '#23351c',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        raised: 'var(--shadow-raised)',
        overlay: 'var(--shadow-overlay)',
      },
      borderRadius: {
        card: '16px',
      },
      // Shrunk ~1-2px off every step of the default scale - this app
      // reads dense/data-table-heavy, not prose, so a slightly smaller
      // default type scale suits it better than Tailwind's stock sizes.
      fontSize: {
        // Kivu OS type scale. micro is for counters and badges only.
        micro: ['0.625rem', { lineHeight: '0.875rem' }],
        caption: ['0.6875rem', { lineHeight: '1rem' }],
        small: ['0.75rem', { lineHeight: '1.125rem' }],
        body: ['0.8125rem', { lineHeight: '1.25rem' }],
        ui: ['0.875rem', { lineHeight: '1.375rem' }],
        title: ['1rem', { lineHeight: '1.5rem' }],
        h3: ['1.125rem', { lineHeight: '1.625rem' }],
        h2: ['1.25rem', { lineHeight: '1.75rem' }],
        h1: ['1.5rem', { lineHeight: '2rem' }],
        display: ['1.75rem', { lineHeight: '2.25rem' }],
        xs: ['0.6875rem', { lineHeight: '0.9375rem' }],
        sm: ['0.8125rem', { lineHeight: '1.125rem' }],
        base: ['0.9375rem', { lineHeight: '1.375rem' }],
        lg: ['1.0625rem', { lineHeight: '1.5rem' }],
        xl: ['1.125rem', { lineHeight: '1.625rem' }],
        '2xl': ['1.3125rem', { lineHeight: '1.75rem' }],
        '3xl': ['1.625rem', { lineHeight: '2rem' }],
      },
    },
  },
  plugins: [],
};
