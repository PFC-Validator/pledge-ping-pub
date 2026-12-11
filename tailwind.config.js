/** @type {import('tailwindcss').Config} */

// Colours resolve at runtime from the tokens in src/styles/tokens.css, in the "H S% L%" form that file
// describes. The alpha placeholder is what keeps `text-base-content/70` and the like working.
const token = (name) => `hsl(var(${name}) / <alpha-value>)`;

// A panel carries a hairline in the token line colour in place of a drop shadow.
const hairline = '0 0 0 1px hsl(var(--line))';

// DaisyUI builds its colour variables from hex values, so the two themes are written in hex and carry the
// Pledge v1 palette for dark and light. The token file then points those variables at the tokens for every
// theme and lane. These values are what remains if that mapping is ever removed.
const daisyTheme = (colors) => ({ ...colors, '--rounded-box': '6px', '--rounded-btn': '4px', '--rounded-badge': '3px' });

module.exports = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  // The templates build these a piece at a time, as `vote-option--${name}`, and a rule of the stylesheet's components
  // layer is kept only for a class the build can see written out somewhere. So they are written out here.
  safelist: [
    'vote-option--yes', 'vote-option--no', 'vote-option--abstain', 'vote-option--veto',
    'floor-lobby--yes', 'floor-lobby--no', 'floor-lobby--abstain', 'floor-lobby--veto', 'floor-lobby--none',
  ],
  theme: {
    extend: {
      colors: {
        yes: token('--t-yes'),
        no: token('--t-no'),
        info: token('--info'),
        main: 'var(--text-main)',
        secondary: 'var(--text-secondary)',
        active: 'var(--bg-active)',
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '6px',
        lg: '8px',
      },
      boxShadow: {
        sm: hairline,
        DEFAULT: hairline,
      },
      fontFamily: {
        sans: ['DM Sans', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['ui-monospace', 'SF Mono', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [require('daisyui')],
  daisyui: {
    themes: [
      {
        dark: daisyTheme({
          'color-scheme': 'dark',
          primary: '#a3f0cb',
          'primary-content': '#102c29',
          secondary: '#f2a65a',
          'secondary-content': '#102c29',
          accent: '#a3f0cb',
          'accent-content': '#102c29',
          neutral: '#1d3b4c',
          'neutral-content': '#dcf4e7',
          'base-100': '#10283b',
          'base-200': '#0b1d2c',
          'base-300': '#274a63',
          'base-content': '#eefaf2',
          info: '#8ecdee',
          'info-content': '#102c29',
          success: '#4fe3ac',
          'success-content': '#102c29',
          warning: '#f2a65a',
          'warning-content': '#102c29',
          error: '#ff8378',
          'error-content': '#102c29',
        }),
      },
      {
        light: daisyTheme({
          'color-scheme': 'light',
          primary: '#0b7a5b',
          'primary-content': '#ffffff',
          secondary: '#f2a65a',
          'secondary-content': '#102c29',
          accent: '#07664f',
          'accent-content': '#ffffff',
          neutral: '#e9eee8',
          'neutral-content': '#122f40',
          'base-100': '#ffffff',
          'base-200': '#eef1ea',
          'base-300': '#d6dbd6',
          'base-content': '#122f40',
          info: '#1f6f94',
          'info-content': '#ffffff',
          success: '#14805f',
          'success-content': '#ffffff',
          warning: '#a97521',
          'warning-content': '#122f40',
          error: '#b23f31',
          'error-content': '#ffffff',
        }),
      },
    ],
    logs: false,
  },
};
