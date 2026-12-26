import { createTheme, type ThemeOptions } from '@mui/material/styles';

declare module '@mui/material/styles' {
  interface Theme { band: string }
  interface ThemeOptions { band?: string }
}

/** Harbour navy marks the platform area, port blue a customer's workspace, so the two are never confused. */
export const NAVY = '#10283F';
const PORT_BLUE = '#0D4A7C';

const base = {
  band: PORT_BLUE,
  palette: {
    primary: { main: '#1565C0' },
    secondary: { main: '#E65100' },
    background: { default: '#F3F6F9' },
    text: { primary: '#14212E', secondary: '#526272' },
    divider: '#D9E0E7',
  },
  typography: {
    fontFamily: '"Archivo Variable", "Segoe UI", system-ui, sans-serif',
    h4: { fontSize: '1.875rem', fontWeight: 700, letterSpacing: '-0.015em' },
    h5: { fontSize: '1.5rem', fontWeight: 700, letterSpacing: '-0.01em' },
    h6: { fontSize: '1.0625rem', fontWeight: 650 },
  },
  shape: { borderRadius: 6 },
  components: {
    MuiButton: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600 } }, defaultProps: { disableElevation: true } },
    MuiCard: { defaultProps: { variant: 'outlined' } },
  },
} satisfies ThemeOptions;

export const theme = createTheme(base);

/** Gantry-crane yellow: marks where you are and the main action, on the dark band only. */
export const CRANE = '#FFC940';
const wide = { fontFamily: '"Archivo Platform", "Archivo Variable", "Segoe UI", system-ui, sans-serif', fontStretch: '118%' };

/** Everything behind the sign-in: wide headings, rounder panels, a dark band on top. */
const signedIn = {
  ...base,
  palette: {
    ...base.palette,
    background: { default: '#EAF0F3' },
    text: { primary: '#12283A', secondary: '#4C6172' },
    divider: '#D5DFE5',
  },
  typography: {
    ...base.typography,
    h4: { ...base.typography.h4, ...wide, letterSpacing: '-0.02em' },
    h5: { ...base.typography.h5, ...wide },
    h6: { ...base.typography.h6, ...wide, fontStretch: '110%' },
  },
  components: {
    ...base.components,
    MuiPaper: { styleOverrides: { outlined: { borderRadius: 10, borderColor: '#D5DFE5' } } },
  },
} satisfies ThemeOptions;

export const customerTheme = createTheme(signedIn);
export const platformTheme = createTheme({ ...signedIn, band: NAVY, palette: { ...signedIn.palette, primary: { main: '#0E5E8F' } } });
