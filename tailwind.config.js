const shade = (n) => `rgb(var(--accent-${n}) / <alpha-value>)`;
const token = (name) => `rgb(var(${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  // Hover styles only apply on devices that can really hover, so taps on phones don't leave things stuck.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      colors: {
        backdrop: token('--bg-backdrop'),
        surface: token('--bg-surface'),
        canvas: token('--bg-canvas'),
        elevated: token('--bg-elevated'),
        'elevated-hover': token('--bg-elevated-hover'),
        input: token('--bg-input'),
        ink: token('--text-primary'),
        secondary: token('--text-secondary'),
        muted: token('--text-muted'),
        line: token('--border-subtle'),
        'line-strong': token('--border-strong'),
        // The accent colour is switchable at runtime (Settings) through CSS variables in index.css.
        accent: {
          200: shade(200),
          300: shade(300),
          400: shade(400),
          500: shade(500),
          600: shade(600),
          700: shade(700),
          800: shade(800),
          900: shade(900),
          950: shade(950),
          fg: token('--accent-fg'),
          soft: token('--accent-soft'),
        },
      },
      keyframes: {
        pop: {
          '0%': { opacity: '0', transform: 'translateY(6px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'none' },
        },
        flash: {
          '0%, 100%': { backgroundColor: 'transparent' },
          '25%': { backgroundColor: 'rgb(var(--accent-500) / 0.25)' },
        },
        sheet: {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'none' },
        },
      },
      animation: {
        pop: 'pop 0.18s ease-out',
        flash: 'flash 1.5s ease-out',
        sheet: 'sheet 0.2s ease-out',
      },
    },
  },
  plugins: [],
};
