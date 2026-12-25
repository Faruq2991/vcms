/** Shared pieces of the platform account's look. Customer screens don't use these. */
import type { ReactNode } from 'react';
import { Box, Typography, type SvgIconProps } from '@mui/material';
import type { OrgStatus } from '../../types';
import { CRANE, NAVY } from '../../theme';

export type IconType = (props: SvgIconProps) => ReactNode;

/** Lighter versions of the status colours, dark text goes on top. Always paired with an icon or a word. */
export const PAINT: Record<OrgStatus, string> = { active: '#5CC795', trial: '#7DBCF0', trial_ended: '#FFA766', overdue: '#FFA766', suspended: '#F2938A' };
export const TINT = { blue: '#DDEBF4', amber: '#FCE8D2', yellow: '#FFF0C4', green: '#D9F0E4', red: '#FBE0DD', grey: '#E6EDF1' };

/** The ribbed steel of a container side. */
export const steel = {
  backgroundImage: 'repeating-linear-gradient(90deg, rgba(16,40,63,.09) 0 2px, transparent 2px 8px)',
  boxShadow: 'inset 0 0 0 2px rgba(16,40,63,.16)', borderRadius: '3px', color: NAVY,
};
export const yellowButton = { bgcolor: CRANE, color: NAVY, '&:hover': { bgcolor: '#FFD769' } };
export const clearButton = { color: '#fff', borderColor: 'rgba(255,255,255,.5)', '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,.08)' } };
export const PAGE = 1240;

export function Badge({ Icon, tint }: { Icon: IconType; tint: string }) {
  return <Box aria-hidden sx={{ width: 40, height: 40, borderRadius: 1.5, bgcolor: tint, color: NAVY, display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon sx={{ fontSize: 22 }} /></Box>;
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** A customer's initials on a small container, painted by status. */
export function CustomerBox({ name, status }: { name: string; status: OrgStatus }) {
  return <Box aria-hidden sx={{ ...steel, bgcolor: PAINT[status], width: 48, height: 36, display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 750, flexShrink: 0 }}>{initials(name)}</Box>;
}

export function PersonCircle({ name }: { name: string }) {
  return <Box aria-hidden sx={{ width: 40, height: 40, borderRadius: '50%', bgcolor: TINT.blue, color: NAVY, display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 700, flexShrink: 0 }}>{initials(name)}</Box>;
}

/** The navy band at the top of every platform page. It continues the top bar and the menu. */
export function Banner({ title, above, children, actions, aside, below }: {
  title: ReactNode; above?: ReactNode; children?: ReactNode; actions?: ReactNode; aside?: ReactNode; below?: ReactNode;
}) {
  return (
    <Box component="section" sx={{ bgcolor: NAVY, color: '#fff', mx: { xs: -2, sm: -3 }, mt: { xs: -2, sm: -3 }, px: { xs: 2, sm: 3 }, pt: { xs: 2, md: 2.5 }, pb: below ? 2 : { xs: 3, md: 3.5 }, mb: 2.5 }}>
      <Box sx={{ maxWidth: PAGE }}>
        {above && <Box sx={{ mb: 1 }}>{above}</Box>}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: aside ? 'minmax(0, 1.2fr) minmax(0, 1fr)' : 'minmax(0, 1fr) auto' }, columnGap: 6, rowGap: 2.5, alignItems: aside ? 'center' : 'end' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h4" component="h1" sx={{ fontSize: { xs: 26, lg: 32 }, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{title}</Typography>
            {children && <Typography component="div" sx={{ color: '#C9D8E4', mt: 1, maxWidth: '64ch' }}>{children}</Typography>}
            {aside && actions && <Box sx={{ mt: 2.5 }}>{actions}</Box>}
          </Box>
          {aside ?? (actions && <Box>{actions}</Box>)}
        </Box>
        {below && <Box sx={{ mt: 2.5 }}>{below}</Box>}
      </Box>
    </Box>
  );
}
