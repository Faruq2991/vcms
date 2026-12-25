import { createTheme, type ThemeOptions } from '@mui/material/styles';

/** Harbour navy marks the platform area, so it is never confused with a customer's workspace. */
export const NAVY = '#10283F';

const base = {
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

/** Gantry-crane yellow: marks where you are and the main action, on navy only. */
export const CRANE = '#FFC940';
const wide = { fontFamily: '"Archivo Platform", "Archivo Variable", "Segoe UI", system-ui, sans-serif', fontStretch: '118%' };

/** The platform account's own look. Customer screens keep the theme above. */
export const platformTheme = createTheme({
  ...base,
  palette: {
    ...base.palette,
    primary: { main: '#0E5E8F' },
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
});
