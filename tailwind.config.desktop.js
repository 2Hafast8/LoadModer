// Base Nordic Palette: Obsidian (#090D0B) & Emerald Primary (#10B981) mapped via CSS variables
function withOpacity(variableName) {
  return ({ opacityValue }) => {
    if (opacityValue !== undefined) {
      return `rgb(var(${variableName}) / ${opacityValue})`;
    }
    return `rgb(var(${variableName}))`;
  };
}

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./src/desktop/renderer/index.html",
    "./src/desktop/renderer/src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        obsidian: {
          bg: withOpacity('--color-obsidian-bg'),
          surface: withOpacity('--color-obsidian-surface'),
          card: withOpacity('--color-obsidian-card'),
          border: withOpacity('--color-obsidian-border'),
          subtle: withOpacity('--color-obsidian-subtle'),
          hover: withOpacity('--color-obsidian-hover'),
        },
        emerald: {
          primary: withOpacity('--color-emerald-primary'),
          active: withOpacity('--color-emerald-active'),
          muted: withOpacity('--color-emerald-muted'),
          dark: withOpacity('--color-emerald-dark'),
          tint: 'var(--color-emerald-tint)',
          200: withOpacity('--color-emerald-200'),
          300: withOpacity('--color-emerald-300'),
          400: withOpacity('--color-emerald-400'),
          500: withOpacity('--color-emerald-500'),
          600: withOpacity('--color-emerald-600'),
          700: withOpacity('--color-emerald-700'),
          800: withOpacity('--color-emerald-800'),
          900: withOpacity('--color-emerald-900'),
          950: withOpacity('--color-emerald-950'),
        },
        nordic: {
          text: withOpacity('--color-nordic-text'),
          muted: withOpacity('--color-nordic-muted'),
          faint: withOpacity('--color-nordic-faint'),
        },
        status: {
          danger: '#EF4444',
          warning: '#F59E0B',
          info: '#38BDF8',
          success: '#22C55E',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['Fira Code', 'JetBrains Mono', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
