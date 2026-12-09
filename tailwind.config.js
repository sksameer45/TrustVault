/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#060a13',
        surface: '#0d1424',
        elevated: '#131d33',
        hover: '#192642',
        'border-subtle': 'rgba(148, 163, 184, 0.14)',
        'border-strong': 'rgba(148, 163, 184, 0.28)',
        'text-primary': '#f1f5f9',
        'text-secondary': '#94a3b8',
        'text-muted': '#64748b',
        emerald: { DEFAULT: '#10b981' },
        cyan: { DEFAULT: '#38bdf8' },
        amber: { DEFAULT: '#f59e0b' },
        rose: { DEFAULT: '#f43f5e' },
        indigo: { DEFAULT: '#818cf8' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
