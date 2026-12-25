import { Link as RouterLink } from 'react-router-dom';
import { Box, Link, Typography } from '@mui/material';
import type { OrgSummary } from '../../types';
import { STATUS, StatusTag, day, daysLeft, timeLeft } from './shared';

const BEFORE = 14;
const AFTER = 60;
const pos = (days: number) => `${((Math.min(Math.max(days, -BEFORE), AFTER) + BEFORE) / (BEFORE + AFTER)) * 100}%`;
const MARKS = [0, 7, 30, 60];

/** Read like a berth schedule: each row is a customer, each bar the time they have left. */
export function Schedule({ rows }: { rows: OrgSummary[] }) {
  const grid = { display: 'grid', gridTemplateColumns: { xs: '1fr', md: '170px 1fr 118px' }, columnGap: 2, alignItems: 'center' };
  return (
    <Box>
      <Box sx={{ ...grid, display: { xs: 'none', md: 'grid' } }}>
        <span />
        <Box sx={{ position: 'relative', height: 20 }}>
          {MARKS.map((d) => (
            <Typography key={d} variant="caption" color="text.secondary"
              sx={{ position: 'absolute', left: pos(d), transform: d === AFTER || d === 0 ? 'translateX(-100%)' : 'translateX(-50%)', whiteSpace: 'nowrap', fontWeight: d ? 400 : 700 }}>
              {d ? `${d} days` : 'Today'}
            </Typography>
          ))}
        </Box>
        <span />
      </Box>
      {rows.map((o) => {
        const d = daysLeft(o.access_ends_at!);
        const color = STATUS[o.status].color;
        return (
          <Box key={o.id} sx={{ ...grid, py: 1, borderTop: '1px solid', borderColor: 'divider', rowGap: 0.75 }}>
            <Box sx={{ minWidth: 0 }}>
              <Link component={RouterLink} to={`/organisations/${o.id}`} underline="hover" color="text.primary" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{o.name}</Link>
              <Box><StatusTag status={o.status} /></Box>
            </Box>
            <Box aria-hidden sx={{ position: 'relative', height: 18, borderRadius: '4px', overflow: 'hidden', bgcolor: '#E6EDF1' }}>
              {MARKS.map((m) => <Box key={m} sx={{ position: 'absolute', top: 0, bottom: 0, left: pos(m), width: m ? '1px' : '2px', bgcolor: m ? '#C9D3DC' : 'text.primary' }} />)}
              <Box sx={{
                position: 'absolute', top: 3, height: 12, left: pos(Math.min(d, 0)),
                width: `calc(${pos(Math.max(d, 0))} - ${pos(Math.min(d, 0))})`, minWidth: 4,
                borderRadius: d > AFTER ? 0 : d > 0 ? '0 4px 4px 0' : '4px 0 0 4px',
                ...(d > 0 ? { bgcolor: color } : { border: `2px solid ${color}` }),
              }} />
            </Box>
            <Typography variant="body2">
              {timeLeft(o.access_ends_at!)}
              <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>{day(o.access_ends_at!)}</Typography>
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}
