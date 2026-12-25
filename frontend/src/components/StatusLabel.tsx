import { Box } from '@mui/material';
import { SHIPMENT_STATUS } from '../shipments';
import type { ShipmentStatus } from '../types';

export default function StatusLabel({ status }: { status: ShipmentStatus }) {
  const { label, color } = SHIPMENT_STATUS[status];
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap', fontSize: 14, fontWeight: 600 }}>
      <Box component="span" sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color }} />{label}
    </Box>
  );
}
