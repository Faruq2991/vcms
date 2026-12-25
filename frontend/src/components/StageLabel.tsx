import { Box, Typography } from '@mui/material';
import WarningIcon from '@mui/icons-material/Warning';
import { STAGES, howLong } from '../shipments';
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
    </Box>
  );
}
