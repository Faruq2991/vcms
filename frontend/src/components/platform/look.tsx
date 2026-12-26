/** Shared pieces of the look behind the sign-in, for customers and the platform manager. */
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, ButtonBase, Paper, Typography, type SvgIconProps } from '@mui/material';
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

/** The dark band at the top of every page. It continues the top bar and the menu. */
export function Banner({ title, above, children, actions, aside, asideFrom = 'md', below }: {
  title: ReactNode; above?: ReactNode; children?: ReactNode; actions?: ReactNode; aside?: ReactNode; asideFrom?: 'md' | 'lg'; below?: ReactNode;
}) {
  return (
    <Box component="section" sx={{ bgcolor: (t) => t.band, color: '#fff', mx: { xs: -2, sm: -3 }, mt: { xs: -2, sm: -3 }, px: { xs: 2, sm: 3 }, pt: { xs: 2, md: 2.5 }, pb: below ? 2 : { xs: 3, md: 3.5 }, mb: 2.5 }}>
      <Box sx={{ maxWidth: PAGE }}>
        {above && <Box sx={{ mb: 1 }}>{above}</Box>}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', [aside ? asideFrom : 'md']: aside ? 'minmax(0, 1.2fr) minmax(0, 1fr)' : 'minmax(0, 1fr) auto' }, columnGap: 6, rowGap: 2.5, alignItems: aside ? 'center' : 'end' }}>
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

/** A number that matters, on its own card. With `to` or `onClick` the whole card is a link. */
export function Figure({ Icon, tint, value, label, to, onClick }: { Icon: IconType; tint: string; value: ReactNode; label: string; to?: string; onClick?: () => void }) {
  const body = (
    <>
      <Badge Icon={Icon} tint={tint} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h5" component="p" sx={{ lineHeight: 1.15, overflowWrap: 'anywhere' }}>{value}</Typography>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
      </Box>
    </>
  );
  const sx = { p: 2, display: 'flex', gap: 1.5, alignItems: 'flex-start', justifyContent: 'flex-start', textAlign: 'left', width: '100%', height: '100%', fontFamily: 'inherit' };
  const press = { ...sx, '&:hover, &.Mui-focusVisible': { bgcolor: '#F3F8FA' } };
  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
      {to ? <ButtonBase component={RouterLink} to={to} sx={press}>{body}</ButtonBase>
        : onClick ? <ButtonBase onClick={onClick} sx={press}>{body}</ButtonBase> : <Box sx={sx}>{body}</Box>}
    </Paper>
  );
}

/** A container on the crane's hook, with the one thing to know painted on its side. */
export function Hanging({ paint, big, small, Icon, label }: { paint: string; big: string; small?: ReactNode; Icon: IconType; label: string }) {
  return (
    <Box sx={{ maxWidth: 520, width: '100%', justifySelf: { md: 'end' } }}>
      <Box aria-hidden sx={{ height: 8, bgcolor: CRANE, borderRadius: '1px', width: '46%', mx: 'auto', position: 'relative', mt: 1 }}>
        <Box sx={{ position: 'absolute', left: 12, right: 12, top: 8, height: 14, borderLeft: '2px solid #fff', borderRight: '2px solid #fff' }} />
      </Box>
      <Box sx={{ ...steel, bgcolor: paint, mt: '14px', px: 2.5, py: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h5" component="p" sx={{ fontSize: { xs: 24, lg: 30 }, lineHeight: 1.15 }}>{big[0].toUpperCase() + big.slice(1)}</Typography>
          {small && <Typography sx={{ fontWeight: 500 }}>{small}</Typography>}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 700 }}><Icon sx={{ fontSize: 20 }} />{label}</Box>
      </Box>
    </Box>
  );
}

/** Filter buttons for the dark band. */
export function Filters({ options, value, onChange }: { options: Array<{ key: string; label: string; count?: number }>; value: string; onChange: (key: string) => void }) {
  return (
    <Box role="group" aria-label="Show" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      {options.map(({ key, label, count }) => {
        const on = key === value;
        return (
          <ButtonBase key={key} aria-pressed={on} onClick={() => onChange(key)}
            sx={{ px: 1.75, py: 0.75, gap: 1, borderRadius: 1, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, border: '1px solid', borderColor: on ? CRANE : 'rgba(255,255,255,.35)', bgcolor: on ? CRANE : 'transparent', color: on ? NAVY : '#fff',
              ...(!on && { '&:hover': { bgcolor: 'rgba(255,255,255,.1)' } }), '&.Mui-focusVisible': { outline: '3px solid #fff', outlineOffset: '1px' } }}>
            {label} {count !== undefined && <Box component="span" sx={{ opacity: on ? 1 : 0.8, fontWeight: 700 }}>{count}</Box>}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/** How much of something is used up, as a slim bar for the dark band. */
export function BandBar({ share }: { share: number }) {
  return <Box aria-hidden sx={{ height: 8, borderRadius: '3px', bgcolor: 'rgba(255,255,255,.22)', overflow: 'hidden' }}><Box sx={{ height: '100%', width: `${Math.min(100, share * 100)}%`, bgcolor: CRANE }} /></Box>;
}

export function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
