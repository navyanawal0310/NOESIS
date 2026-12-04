/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Warm Charcoal & Terracotta Editorial Design System
        background: '#141413',
        sidebar: '#1B1B19',
        surface: '#242422',
        elevated: '#2C2C29',
        border: '#343430',
        primary: {
          DEFAULT: '#F0EEE6',
          accent: '#D97757',
        },
        secondary: '#B0AEA6',
        muted: '#7E7C75',
        accent: {
          DEFAULT: '#D97757',
          hover: '#E08A6C',
          muted: 'rgba(217, 119, 87, 0.14)',
        },

        // Semantic States
        semantic: {
          success: '#5E9E7C',
          conflict: '#D96B57',
          warning: '#D99B43',
          info: '#4B93A6',
        },

        // Backward compatibility mappings harmonized onto warm editorial surfaces
        obsidian: {
          950: '#141413',
          900: '#1B1B19',
          850: '#1F1F1D',
          800: '#242422',
        },
        graphite: {
          950: '#141413',
          900: '#1B1B19',
          850: '#1F1F1D',
          800: '#242422',
          750: '#2C2C29',
          700: '#343430',
          600: '#494842',
          500: '#7E7C75',
          400: '#B0AEA6',
        },
        indigo: {
          400: '#6B8AFD',
          500: '#6B8AFD',
          600: '#5773DB',
          700: '#455DB8',
          900: '#1E2438',
        },
        cyan: {
          400: '#4B93A6',
          500: '#4B93A6',
          600: '#3E7B8B',
          900: '#1A2B30',
        },
        emerald: {
          400: '#5E9E7C',
          500: '#5E9E7C',
          600: '#4B8265',
          900: '#1A2B22',
        },
        coral: {
          400: '#D96B57',
          500: '#D96B57',
          600: '#BF5845',
          900: '#331D19',
        },
        amber: {
          400: '#D99B43',
          500: '#D97757',
          600: '#C46849',
          900: '#2E2318',
        },
      },
      fontFamily: {
        sans: ['Geist Sans', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'SFMono-Regular', 'Roboto Mono', 'Menlo', 'monospace'],
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '10px',
      },
    },
  },
  plugins: [],
}
