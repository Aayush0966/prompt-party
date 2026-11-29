import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        sky: 'rgb(var(--c-sky) / <alpha-value>)',
        sun: 'rgb(var(--c-sun) / <alpha-value>)',
        bubblegum: 'rgb(var(--c-bubblegum) / <alpha-value>)',
        mint: 'rgb(var(--c-mint) / <alpha-value>)',
        tangerine: 'rgb(var(--c-tangerine) / <alpha-value>)',
        grape: 'rgb(var(--c-grape) / <alpha-value>)',
        tomato: 'rgb(var(--c-tomato) / <alpha-value>)',
        lime: 'rgb(var(--c-lime) / <alpha-value>)',
        // Cards, fields and light buttons. Themes re-map it.
        white: 'rgb(var(--c-paper) / <alpha-value>)',
      },
      fontFamily: {
        display: ['var(--font-display)', 'Impact', 'system-ui', 'sans-serif'],
        body: ['var(--font-body)', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        chunk: 'var(--chunk-shadow)',
        'chunk-sm': 'var(--chunk-shadow-sm)',
        'chunk-lg': 'var(--chunk-shadow-lg)',
      },
      keyframes: {
        pop: {
          '0%': { transform: 'scale(.5)', opacity: '0' },
          '70%': { transform: 'scale(1.08)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        rise: {
          '0%': { transform: 'translateY(18px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        floaty: {
          '0%,100%': { transform: 'translateY(0) rotate(var(--r, 0deg))' },
          '50%': { transform: 'translateY(-12px) rotate(var(--r, 0deg))' },
        },
        wiggle: {
          '0%,100%': { transform: 'rotate(-5deg)' },
          '50%': { transform: 'rotate(5deg)' },
        },
        tick: {
          '0%,100%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.1)' },
        },
        crown: {
          '0%': { transform: 'translateY(-320px) rotate(-35deg)', opacity: '0' },
          '60%': { transform: 'translateY(10px) rotate(10deg)', opacity: '1' },
          '100%': { transform: 'translateY(0) rotate(-8deg)', opacity: '1' },
        },
        shimmer: {
          '0%': { backgroundPosition: '200% 0' },
          '100%': { backgroundPosition: '-200% 0' },
        },
        dot: {
          '0%,80%,100%': { transform: 'translateY(0)' },
          '40%': { transform: 'translateY(-10px)' },
        },
        spinner: {
          '0%': { transform: 'rotate(0deg)' },
          '100%': { transform: 'rotate(360deg)' },
        },
        shake: {
          '0%,100%': { transform: 'translateX(0)' },
          '25%': { transform: 'translateX(-6px)' },
          '75%': { transform: 'translateX(6px)' },
        },
      },
      animation: {
        pop: 'pop .45s cubic-bezier(.2,.9,.3,1.3) both',
        rise: 'rise .4s ease-out both',
        floaty: 'floaty 4s ease-in-out infinite',
        wiggle: 'wiggle 1.1s ease-in-out infinite',
        tick: 'tick .5s ease-in-out infinite',
        crown: 'crown 1s cubic-bezier(.3,1.3,.5,1) .4s both',
        shimmer: 'shimmer 1.6s linear infinite',
        dot: 'dot 1.2s ease-in-out infinite',
        spinner: 'spinner 3s linear infinite',
        shake: 'shake .35s ease-in-out',
      },
    },
  },
  plugins: [],
};

export default config;
