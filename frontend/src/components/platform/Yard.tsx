import { Link as RouterLink } from 'react-router-dom';
import { Box, ButtonBase, Typography } from '@mui/material';
import type { OrgStatus, OrgSummary } from '../../types';
import { CRANE, NAVY } from '../../theme';
import { STATUS } from './shared';

/** Lighter versions of the status colours, for navy. The icon says the same thing, so colour is never the only clue. */
const PAINT: Record<OrgStatus, string> = { active: '#5CC795', trial: '#7DBCF0', trial_ended: '#FFA766', overdue: '#FFA766', suspended: '#F2938A' };
const STACK: OrgStatus[] = ['active', 'trial', 'suspended', 'overdue', 'trial_ended']; // ground first; the ones to act on sit on top
const KEEP: OrgStatus[] = ['trial_ended', 'overdue', 'trial', 'active', 'suspended'];
const SLOTS = 12;
const slot = { width: { xs: 'calc((100% - 8px) / 3)', lg: 'calc((100% - 12px) / 4)' }, height: 40, borderRadius: '3px' };

/** Every customer as a container in the yard, painted by status. Click one to open the account. */
export function Yard({ orgs }: { orgs: OrgSummary[] }) {
  const room = orgs.length > SLOTS ? SLOTS - 1 : SLOTS;
  const shown = [...orgs].sort((a, b) => KEEP.indexOf(a.status) - KEEP.indexOf(b.status)).slice(0, room)
    .sort((a, b) => STACK.indexOf(a.status) - STACK.indexOf(b.status));
  const more = orgs.length - shown.length;
  const present = KEEP.filter((s) => shown.some((o) => o.status === s));
  return (
    <Box>
      <Box sx={{ position: 'relative', pt: 8, px: 2.25, borderBottom: '3px solid rgba(255,255,255,.28)' }}>
        <Box aria-hidden>
          <Box sx={{ position: 'absolute', top: 6, left: 0, right: 0, height: 12, bgcolor: CRANE, borderRadius: '2px', backgroundImage: `repeating-linear-gradient(60deg, transparent 0 9px, ${NAVY} 9px 11px)`, border: `2px solid ${CRANE}` }} />
          {['left', 'right'].map((side) => <Box key={side} sx={{ position: 'absolute', top: 6, bottom: 0, [side]: 0, width: 6, bgcolor: CRANE }} />)}
          <Box sx={{ position: 'absolute', top: 18, right: '22%', width: 40, height: 7, bgcolor: '#fff', borderRadius: '0 0 2px 2px' }} />
          <Box sx={{ position: 'absolute', top: 25, right: 'calc(22% + 8px)', width: 24, height: 16, borderLeft: '1.5px solid #fff', borderRight: '1.5px solid #fff' }} />
          <Box sx={{ position: 'absolute', top: 41, right: 'calc(22% - 4px)', width: 48, height: 5, bgcolor: CRANE, borderRadius: '1px' }} />
        </Box>
        <Box sx={{ position: 'relative', display: 'flex', flexWrap: 'wrap-reverse', gap: '4px' }}>
          {shown.map((o) => {
            const { Icon, label } = STATUS[o.status];
            return (
              <ButtonBase key={o.id} component={RouterLink} to={`/organisations/${o.id}`} title={`${o.name}: ${label}`} aria-label={`${o.name}, ${label}`}
                sx={{ ...slot, px: 1, gap: 0.5, justifyContent: 'flex-start', color: NAVY, bgcolor: PAINT[o.status],
                  backgroundImage: 'repeating-linear-gradient(90deg, rgba(16,40,63,.09) 0 2px, transparent 2px 8px)', boxShadow: 'inset 0 0 0 2px rgba(16,40,63,.16)',
                  '&:hover': { filter: 'brightness(1.08)' }, '&.Mui-focusVisible': { outline: '3px solid #fff', outlineOffset: '1px', zIndex: 1 } }}>
                <Icon sx={{ fontSize: 16, flexShrink: 0 }} />
                <Typography component="span" sx={{ fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.name}</Typography>
              </ButtonBase>
            );
          })}
          {more > 0 && (
            <ButtonBase component={RouterLink} to="/organisations" sx={{ ...slot, bgcolor: 'rgba(255,255,255,.16)', color: '#fff', '&:hover': { bgcolor: 'rgba(255,255,255,.24)' }, '&.Mui-focusVisible': { outline: '3px solid #fff' } }}>
              <Typography component="span" sx={{ fontSize: 13, fontWeight: 650 }}>{more} more</Typography>
            </ButtonBase>
          )}
          {Array.from({ length: Math.max(0, SLOTS - shown.length - (more > 0 ? 1 : 0)) }, (_, i) => (
            <Box key={i} aria-hidden sx={{ ...slot, border: '1px dashed rgba(255,255,255,.2)' }} />
          ))}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, mt: 1.25, minHeight: 22 }}>
        {present.map((s) => {
          const { Icon, label } = STATUS[s];
          return <Box key={s} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 14, color: '#D6E2EC' }}><Icon sx={{ fontSize: 16, color: PAINT[s] }} />{label}</Box>;
        })}
        {!orgs.length && <Typography variant="body2" sx={{ color: '#D6E2EC' }}>Each customer that signs up becomes a container here.</Typography>}
      </Box>
    </Box>
  );
}
