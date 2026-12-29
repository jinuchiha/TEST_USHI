const navy = {
  50: '#F1F4F9',
  100: '#E1E7F1',
  200: '#C5D0E3',
  300: '#9DAECB',
  400: '#6F86AE',
  500: '#4A6491',
  600: '#364E78',
  700: '#2A3E62',
  800: '#1F2F4D',
  900: '#16233F',
  950: '#0E1729',
};

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './index.tsx',
    './App.tsx',
    './constants.ts',
    './utils.ts',
    './components/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    // Small, consistent radii everywhere: overrides Tailwind's soft defaults.
    borderRadius: {
      none: '0',
      sm: '3px',
      DEFAULT: '4px',
      md: '5px',
      lg: '7px',
      xl: '9px',
      '2xl': '11px',
      '3xl': '13px',
      full: '9999px',
    },
    extend: {
      colors: {
        // One accent only: the purple/indigo "AI" hues resolve to the brand's ink-navy scale.
        indigo: navy,
        violet: navy,
        purple: navy,
        fuchsia: navy,
        primary: 'var(--color-primary)',
        'primary-dark': 'var(--color-primary-dark)',
        accent: 'var(--color-accent)',
        danger: 'var(--color-danger)',
        warning: 'var(--color-warning)',
        success: 'var(--color-success)',
        background: 'var(--color-bg-primary)',
        surface: 'var(--color-bg-secondary)',
        'surface-muted': 'var(--color-bg-muted)',
        'text-primary': 'var(--color-text-primary)',
        'text-secondary': 'var(--color-text-secondary)',
        'text-tertiary': 'var(--color-text-tertiary)',
        'text-accent': 'var(--color-text-accent)',
        border: 'var(--color-border)',
      },
      fontFamily: {
        sans: ['var(--font-ui)'],
        mono: ['var(--font-mono)'],
      },
      boxShadow: {
        subtle: 'var(--shadow-sm)',
        raised: 'var(--shadow-md)',
        floating: 'var(--shadow-lg)',
        glow: 'var(--shadow-glow)',
        'inner-glow': 'inset 0 0 0 1px rgba(255,255,255,0.06)',
      },
    },
  },
  plugins: [],
};
