import { Box, Tooltip, Typography } from '@mui/material';
import type { TrendMonth } from '../../types';

const label = (m: string, style: 'short' | 'long') =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: style, timeZone: 'UTC', ...(style === 'long' && { year: 'numeric' }) });

/** One measure over six months. Hover or focus a bar for its value; the table is for screen readers. */
export function Trend({ title, data, field, format = (n) => n.toLocaleString() }: {
  title: string; data: TrendMonth[]; field: 'signups' | 'shipments' | 'revenue'; format?: (n: number) => string;
}) {
  const max = Math.max(...data.map((d) => d[field]), 1);
  const last = data[data.length - 1];
  const before = data[data.length - 2];
  if (data.every((d) => !d[field])) {
    return (
      <Box>
        <Typography variant="body2" color="text.secondary">{title}</Typography>
        <Typography sx={{ mt: 0.25 }}>Nothing in the last six months.</Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ position: 'relative' }}>
      <Typography variant="body2" color="text.secondary">{title}</Typography>
      <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 22, fontWeight: 700 }}>
          {format(last[field])} <Typography component="span" variant="body2" color="text.secondary">this month</Typography>
        </Typography>
        {before && <Typography variant="body2" color="text.secondary">{format(before[field])} in {label(before.month, 'long').split(' ')[0]}</Typography>}
      </Box>
      <Box aria-hidden sx={{ display: 'flex', gap: '2px', height: 72, mt: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        {data.map((d) => (
          <Tooltip key={d.month} arrow title={`${label(d.month, 'long')}: ${format(d[field])}`}>
            <Box sx={{ flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', '&:hover > div': { filter: 'brightness(.85)' } }}>
              <Box sx={{ width: '100%', maxWidth: 32, height: d[field] ? `${Math.max((d[field] / max) * 100, 3)}%` : 0, bgcolor: d === last ? 'primary.main' : '#7BA3BF', borderRadius: '4px 4px 0 0' }} />
            </Box>
          </Tooltip>
        ))}
      </Box>
      <Box aria-hidden sx={{ display: 'flex', gap: '2px' }}>
        {data.map((d) => <Typography key={d.month} variant="caption" color="text.secondary" sx={{ flex: 1, textAlign: 'center' }}>{label(d.month, 'short')}</Typography>)}
      </Box>
      <Box sx={{ position: 'absolute', top: 0, left: 0, width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' }}>
        <table>
          <caption>{title}</caption>
          <tbody>{data.map((d) => <tr key={d.month}><th>{label(d.month, 'long')}</th><td>{format(d[field])}</td></tr>)}</tbody>
        </table>
      </Box>
    </Box>
  );
}
