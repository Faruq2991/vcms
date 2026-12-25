import { Box, Typography } from '@mui/material';
import WarningIcon from '@mui/icons-material/Warning';
import { ISSUES, STAGES, freeDays, howLong } from '../shipments';
import type { ShipmentListItem } from '../types';

/** Stage with how long it has been there; flagged when that is too long. */
export default function StageLabel({ shipment: s }: { shipment: ShipmentListItem }) {
  return (
    <Box>
      <Typography component="span" sx={{ fontSize: 14, fontWeight: 600 }}>{STAGES[s.stage].label}</Typography>
      {s.stage !== 'picked_up' && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 14, color: s.is_stuck ? '#8A4B00' : 'text.secondary', fontWeight: s.is_stuck ? 600 : 400 }}>
          {s.is_stuck && <WarningIcon sx={{ fontSize: 16, color: '#B45309' }} />}
          {s.is_stuck ? `Stuck for ${howLong(s.stage_changed_at)}` : `For ${howLong(s.stage_changed_at)}`}
        </Box>
      )}
      {(s.demurrage === 'over' || s.demurrage === 'soon') && s.days_left !== null && (
        <Typography sx={{ fontSize: 14, fontWeight: 600, color: s.demurrage === 'over' ? '#B42318' : '#8A4B00' }}>Free days: {freeDays(s.days_left).toLowerCase()}</Typography>
      )}
      {s.stage !== 'picked_up' && s.open_issues.length > 0 && (
        <Typography sx={{ fontSize: 14 }}>{s.open_issues.length === 1 ? ISSUES[s.open_issues[0].type] : `${s.open_issues.length} open issues`}</Typography>
      )}
    </Box>
  );
}
