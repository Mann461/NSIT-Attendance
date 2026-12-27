/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'DM Sans', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['var(--font-display)', 'Sora', 'system-ui', 'sans-serif'],
        serif: ['var(--font-display)', 'Sora', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        primary: {
          DEFAULT: '#4F46E5',
          hover: '#4338CA',
          soft: '#EEF2FF',
          50: '#EEF2FF',
          100: '#E0E7FF',
          200: '#C7D2FE',
          500: '#6366F1',
          600: '#4F46E5',
          700: '#4338CA',
          800: '#3730A3',
          900: '#312E81',
        },
        secondary: '#64748B',
        canvas: '#F7F8FC',
        surface: '#FFFFFF',
        ink: '#171B2C',
        muted: '#737B90',
        success: {
          DEFAULT: '#16A37A',
          soft: '#ECFDF5',
          border: '#A7F3D0',
        },
        warning: {
          DEFAULT: '#E9A23B',
          soft: '#FFFBEB',
          border: '#FDE68A',
        },
        danger: {
          DEFAULT: '#DC5555',
          soft: '#FEF2F2',
          border: '#FECACA',
        },
        line: '#E8EAF1',
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(23, 27, 44, 0.04), 0 1px 3px 0 rgba(23, 27, 44, 0.03)',
        soft: '0 4px 20px -2px rgba(23, 27, 44, 0.06)',
        modal: '0 20px 50px -12px rgba(23, 27, 44, 0.22)',
      },
      borderRadius: {
        card: '14px',
      },
    },
  },
  plugins: [],
};
