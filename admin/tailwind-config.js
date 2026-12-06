// Same colours, fonts and type sizes as the portfolio (index.html). Kept in a file because the
// dashboard's security policy does not allow inline scripts.
tailwind.config = {
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      colors: {
        cream: { 50: '#FFFDF9', 100: '#FAF7F0', 200: '#F4EFE6', 300: '#EADFCF' },
        sun: { 100: '#FEF9C3', 200: '#FEF08A', 300: '#FDE047', 400: '#FACC15', 500: '#EAB308' },
        berry: { 500: '#EC4899', 600: '#DB2777', 700: '#BE185D', 800: '#9D174D', 900: '#831843' },
        charcoal: { 800: '#1F2421', 900: '#111815' },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
        brand: ['Margarine', 'cursive'],
      },
      fontSize: {
        'headline-lg': ['2.25rem', { lineHeight: '2.75rem', letterSpacing: '-0.02em', fontWeight: '700' }],
        'headline-lg-mobile': ['1.75rem', { lineHeight: '2.25rem', letterSpacing: '-0.015em', fontWeight: '700' }],
        'headline-sm': ['1.25rem', { lineHeight: '1.75rem', letterSpacing: '-0.01em', fontWeight: '600' }],
        'body-md': ['1rem', { lineHeight: '1.625rem', letterSpacing: '0em', fontWeight: '400' }],
        'body-sm': ['0.875rem', { lineHeight: '1.375rem', letterSpacing: '0em', fontWeight: '400' }],
      },
    },
  },
};
