/** @type {import('tailwindcss').Config} */
export default {
  content: ['./web/index.html', './web/src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"SF Pro Display"',
          '"Helvetica Neue"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
        mono: ['"SF Mono"', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        ink: {
          50: '#f7f7f8',
          100: '#eeeef0',
          200: '#dddde2',
          300: '#c3c3cb',
          400: '#9a9aa5',
          500: '#75757f',
          600: '#55555e',
          700: '#3f3f46',
          800: '#27272a',
          900: '#18181b',
          950: '#0b0b0d',
        },
        accent: {
          DEFAULT: '#0a84ff',
          soft: '#eaf3ff',
        },
      },
      borderRadius: {
        xl2: '1.125rem',
        xl3: '1.5rem',
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,17,20,0.04), 0 8px 24px -12px rgba(16,17,20,0.12)',
        pop: '0 12px 48px -12px rgba(16,17,20,0.24)',
        inset: 'inset 0 0 0 1px rgba(16,17,20,0.06)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-400px 0' },
          '100%': { backgroundPosition: '400px 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up .28s cubic-bezier(.22,.61,.36,1) both',
        shimmer: 'shimmer 1.4s linear infinite',
      },
    },
  },
  plugins: [],
};
