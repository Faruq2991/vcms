import { createTheme } from '@mui/material/styles';

/** Harbour navy marks the platform area, so it is never confused with a customer's workspace. */
export const NAVY = '#10283F';

export const theme = createTheme({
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
});
