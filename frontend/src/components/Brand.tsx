import { Box } from '@mui/material';

/** The product's name. Also set in index.html, public/manifest.json and the backend's APP_NAME. */
export const NAME = 'D Odogwu';
export const NOT_CUSTOMS = `${NAME} is independent software. It is not part of the Nigeria Customs Service or its B'Odogwu platform.`;

export function Mark({ size = 28 }: { size?: number }) {
  return <Box component="img" src="/favicon.svg" alt="" sx={{ width: size, height: size, display: 'block', flexShrink: 0 }} />;
}
