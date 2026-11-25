/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Refined Design System Core Surfaces & Text
        background: '#09090B',
        sidebar: '#0C0C0E',
        surface: '#111113',
        elevated: '#18181B',
        border: '#27272A',
        primary: {
          DEFAULT: '#FAFAFA',
          accent: '#2DD4BF',
        },
        secondary: '#A1A1AA',
        muted: '#71717A',
        accent: {
          DEFAULT: '#2DD4BF',
          hover: '#14B8A6',
          muted: 'rgba(45, 212, 191, 0.1)',
        },

        // Semantic Colors
        semantic: {
          success: '#10B981',
          conflict: '#EF4444',
          warning: '#F59E0B',
          info: '#3B82F6',
        },

        // Backward compatibility mappings for individual view components
        obsidian: {
          950: '#09090B',
          900: '#0C0C0E',
          850: '#111113',
          800: '#18181B',
        },
        graphite: {
          950: '#09090B',
          900: '#111113',
          850: '#151518',
          800: '#18181B',
          750: '#27272A',
          700: '#3F3F46',
          600: '#52525B',
          500: '#71717A',
          400: '#A1A1AA',
        },
        indigo: {
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          900: '#1e1b4b',
        },
        cyan: {
          400: '#22d3ee',
          500: '#06b6d4',
          600: '#0891b2',
          900: '#164e63',
        },
        emerald: {
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          900: '#064e3b',
        },
        coral: {
          400: '#f87171',
          500: '#ef4444',
          600: '#dc2626',
          900: '#7f1d1d',
        },
        amber: {
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
          900: '#78350f',
        },
      },
      fontFamily: {
        sans: ['Geist Sans', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'SFMono-Regular', 'Roboto Mono', 'Menlo', 'monospace'],
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '6px',
        lg: '8px',
      },
    },
  },
  plugins: [],
}
