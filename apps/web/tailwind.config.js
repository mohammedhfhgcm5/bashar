/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
      },
      colors: {
        ink: '#0f172a',
        muted: '#64748b',
        paper: '#f3f5f9',
        card: '#ffffff',
        subtle: '#f7f8fb',
        line: '#e4e7ee',
        pine: {
          DEFAULT: '#2f3e9e',
          600: '#26338a',
          700: '#1f2a72',
          50: '#eef0fb',
          100: '#dfe3f7',
        },
        brass: {
          DEFAULT: '#c88a1e',
          50: '#fdf6e7',
        },
        danger: {
          DEFAULT: '#be123c',
          50: '#fff1f3',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,0.04), 0 4px 16px -4px rgba(15,23,42,0.06)',
        lift: '0 2px 4px rgba(15,23,42,0.04), 0 12px 32px -8px rgba(15,23,42,0.12)',
        focus: '0 0 0 4px rgba(47,62,158,0.14)',
      },
      borderRadius: {
        '2xl': '1.125rem',
      },
    },
  },
  plugins: [],
}
