import { Link as RouterLink, useLocation } from 'react-router-dom';
import { Alert, Button } from '@mui/material';
import { useAuth } from '../hooks/useAuth';
import { day, daysLeft, timeLeft } from './platform/shared';

/** Tells the owner when time is nearly up (last 7 days) or already over. */
export default function TrialBanner() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const org = user?.organisation;
  if (user?.role !== 'owner' || !org?.access_ends_at || pathname === '/billing') return null;
  const left = daysLeft(org.access_ends_at);
  if (left > 7) return null;
  const what = org.status === 'trial' || org.status === 'trial_ended' ? 'free trial' : `${org.plan_name} plan`;
  return (
    <Alert severity={left > 0 ? 'info' : 'warning'} sx={{ mb: 2.5 }}
      action={<Button color="inherit" size="small" component={RouterLink} to="/billing">{what === 'free trial' ? 'Choose a plan' : 'Renew'}</Button>}>
      {left > 0 ? `Your ${what} ends on ${day(org.access_ends_at)} (${timeLeft(org.access_ends_at)}).` : `Your ${what} ended on ${day(org.access_ends_at)}.`}
    </Alert>
  );
}
