/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./src/**/*.{astro,html,js,ts,md,mdx}",
  ],
  safelist: [
    'from-info', 'to-primary',
    'from-success',
    'from-warning', 'to-error',
    'from-gray-700', 'to-black',
    'from-gray-600', 'to-gray-800',
    'from-blue-500', 'to-cyan-500',
    'from-purple-500', 'to-purple-700',
    'from-gray-500', 'to-gray-700'
  ],
  darkMode: ['class', ':is([data-theme="dark"], [data-theme="terminal"])'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', '"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', '"Noto Sans CJK SC"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        background: 'rgb(var(--color-background) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        border: 'rgb(var(--color-border) / <alpha-value>)',
        success: 'rgb(var(--color-success) / <alpha-value>)',
        warning: 'rgb(var(--color-warning) / <alpha-value>)',
        error: 'rgb(var(--color-error) / <alpha-value>)',
        info: 'rgb(var(--color-info) / <alpha-value>)',
        ring: 'rgb(var(--color-ring) / <alpha-value>)',
        'primary-foreground': 'var(--primary-foreground)',
        'text-main': 'rgb(var(--color-text-main) / <alpha-value>)',
        'text-muted': 'rgb(var(--color-text-muted) / <alpha-value>)',
      },
      borderRadius: {
        sm: 'var(--radius-sm, 0.25rem)',
        DEFAULT: 'var(--radius-md, 0.375rem)',
        md: 'var(--radius-md, 0.375rem)',
        lg: 'var(--radius-lg, 0.5rem)',
        xl: 'var(--radius-lg, 0.75rem)',
        '2xl': 'var(--radius-lg, 1rem)',
      },
      boxShadow: {
        sm: 'var(--band-shadow-sm, 0 1px 2px rgba(15, 23, 42, 0.06))',
        DEFAULT: 'var(--band-shadow-sm, 0 1px 3px rgba(15, 23, 42, 0.08))',
        md: 'var(--band-shadow-md, 0 12px 32px rgba(15, 23, 42, 0.14))',
        lg: 'var(--band-shadow-md, 0 24px 64px rgba(15, 23, 42, 0.18))',
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-in-out',
        'slide-up': 'slideUp 0.5s ease-out',
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(20px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        }
      }
    },
  },
  plugins: [],
};
