import { Link as RouterLink, useLocation } from 'react-router-dom';
import { Alert, Button } from '@mui/material';
import { useAuth } from '../hooks/useAuth';
import { day, daysLeft, timeLeft } from './platform/shared';

/** The owner hears about it in the last 7 days; once time is over, the whole team is told why they can't edit. */
export default function TrialBanner() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const org = user?.organisation;
  if (!org?.access_ends_at || pathname === '/billing') return null;

  const owner = user?.role === 'owner';
  const trial = org.status === 'trial' || org.status === 'trial_ended';
  const what = trial ? 'free trial' : `${org.plan_name} plan`;
  if (!org.is_read_only && (!owner || daysLeft(org.access_ends_at) > 7)) return null;

  return (
    <Alert severity={org.is_read_only ? 'warning' : 'info'} sx={{ borderRadius: 0, mx: { xs: -2, sm: -3 }, mt: { xs: -2, sm: -3 }, mb: { xs: 2, sm: 3 }, px: { xs: 2, sm: 3 } }}
      action={owner && <Button color="inherit" size="small" component={RouterLink} to="/billing">{trial ? 'Choose a plan' : 'Renew'}</Button>}>
      {org.is_read_only
        ? `Your ${what} ended on ${day(org.access_ends_at)}. You can view your records but not add or change them${owner ? '.' : ' until the owner renews.'}`
        : `Your ${what} ends on ${day(org.access_ends_at)} (${timeLeft(org.access_ends_at)}). After that your records become view-only.`}
    </Alert>
  );
}
