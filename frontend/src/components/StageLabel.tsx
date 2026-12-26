import { Box, Typography } from '@mui/material';
import WarningIcon from '@mui/icons-material/Warning';
import { ISSUES, PAAR, STAGES, due, freeDays, howLong } from '../shipments';
import type { ShipmentListItem } from '../types';

function Line({ warn, children }: { warn: boolean; children: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 14, color: warn ? '#8A4B00' : 'text.secondary', fontWeight: warn ? 600 : 400 }}>
      {warn && <WarningIcon sx={{ fontSize: 16, color: '#B45309' }} />}{children}
    </Box>
  );
}

/** Where the cargo is, and whatever is holding it up. */
export default function StageLabel({ shipment: s }: { shipment: ShipmentListItem }) {
  const stuck = s.stuck_on.includes('stage');
  return (
    <Box>
      <Typography component="span" sx={{ fontSize: 14, fontWeight: 600 }}>{STAGES[s.stage].label}</Typography>
      {s.stage === 'in_transit' ? <Line warn={s.stuck_on.includes('late')}>{due(s.arrival_date)}</Line>
        : s.stage !== 'picked_up' && <Line warn={stuck}>{`${stuck ? 'Stuck for' : 'For'} ${howLong(s.stage_changed_at)}`}</Line>}
      {s.stage !== 'picked_up' && s.paar_status && s.paar_status !== 'approved' && (
        <Line warn={s.stuck_on.includes('paar')}>{s.paar_status === 'applied' && s.paar_changed_at ? `${PAAR.applied} ${howLong(s.paar_changed_at)} ago` : PAAR[s.paar_status]}</Line>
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
