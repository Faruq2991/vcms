/** How a shipment looks at a glance: what it is, and whether it needs someone. */
import { Box } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import DirectionsBoatIcon from '@mui/icons-material/DirectionsBoat';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import ErrorIcon from '@mui/icons-material/Error';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import ViewWeekIcon from '@mui/icons-material/ViewWeek';
import WarningIcon from '@mui/icons-material/Warning';
import type { ShipmentListItem } from '../types';
import { steel, type IconType } from './platform/look';

export type Condition = 'over' | 'attention' | 'sea' | 'moving' | 'released' | 'finished';

/** Most urgent first. The paint is light enough for dark text, and always comes with the icon or the words. */
export const CONDITIONS: Record<Condition, { label: string; paint: string; Icon: IconType }> = {
  over: { label: 'Demurrage running', paint: '#F2938A', Icon: ErrorIcon },
  attention: { label: 'Needs attention', paint: '#FFA766', Icon: WarningIcon },
  sea: { label: 'In transit', paint: '#8FD6D0', Icon: DirectionsBoatIcon },
  moving: { label: 'On track', paint: '#7DBCF0', Icon: LocalShippingIcon },
  released: { label: 'Released', paint: '#5CC795', Icon: CheckCircleIcon },
  finished: { label: 'Picked up', paint: '#C6D3DB', Icon: DoneAllIcon },
};
export const CONDITION_ORDER = Object.keys(CONDITIONS) as Condition[];

export function conditionOf(s: ShipmentListItem): Condition {
  if (s.stage === 'picked_up') return 'finished';
  if (s.demurrage === 'over') return 'over';
  if (s.is_stuck || s.demurrage === 'soon' || s.open_issues.length > 0) return 'attention';
  if (s.stage === 'in_transit') return 'sea';
  return s.stage === 'released' ? 'released' : 'moving';
}

export const ContainerIcon = ViewWeekIcon;
export const CarIcon = DirectionsCarIcon;
const hasContainer = (s: ShipmentListItem) => /\bcontainers?\b/i.test(s.title);

/** A small container, or a car, painted by condition. */
export function CargoBox({ shipment: s }: { shipment: ShipmentListItem }) {
  const boxed = hasContainer(s);
  const Icon = boxed ? ContainerIcon : CarIcon;
  return (
    <Box aria-hidden sx={{ ...steel, ...(!boxed && { backgroundImage: 'none', borderRadius: '8px' }), bgcolor: CONDITIONS[conditionOf(s)].paint, width: 48, height: 36, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
      <Icon sx={{ fontSize: 22 }} />
    </Box>
  );
}
