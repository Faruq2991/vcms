import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, ButtonBase, CircularProgress, Link, Paper, Typography, type SvgIconProps } from '@mui/material';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import GroupsIcon from '@mui/icons-material/Groups';
import HourglassTopIcon from '@mui/icons-material/HourglassTop';
import MailIcon from '@mui/icons-material/MailOutline';
import PaymentsIcon from '@mui/icons-material/Payments';
import SellIcon from '@mui/icons-material/Sell';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import { api } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import type { OrgSummary, PlatformOverview } from '../../types';
import { CRANE, NAVY } from '../../theme';
import { Panel, errorText, naira, plural } from '../../components/platform/shared';
import { Schedule } from '../../components/platform/Schedule';
import { Trend } from '../../components/platform/Trend';
import { Yard } from '../../components/platform/Yard';

type IconType = (props: SvgIconProps) => ReactNode;
interface Task { key: string; Icon: IconType; tint: string; title: string; text: string; action: ReactNode }

const BLUE = '#DDEBF4';
const AMBER = '#FCE8D2';
const YELLOW = '#FFF0C4';

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function Badge({ Icon, tint }: { Icon: IconType; tint: string }) {
  return <Box aria-hidden sx={{ width: 40, height: 40, borderRadius: 1.5, bgcolor: tint, color: NAVY, display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon sx={{ fontSize: 22 }} /></Box>;
}

function TaskRow({ t }: { t: Task }) {
  return (
    <Box sx={{ display: 'flex', gap: 2, alignItems: { sm: 'center' }, flexWrap: { xs: 'wrap', sm: 'nowrap' }, py: 1.75, borderTop: '1px solid', borderColor: 'divider' }}>
      <Badge Icon={t.Icon} tint={t.tint} />
      <Box sx={{ flex: { xs: '1 1 calc(100% - 56px)', sm: 1 }, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 650 }}>{t.title}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{t.text}</Typography>
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexShrink: 0, pl: { xs: 7, sm: 0 } }}>{t.action}</Box>
    </Box>
  );
}

function Figure({ Icon, tint, value, label, to }: { Icon: IconType; tint: string; value: string | number; label: string; to?: string }) {
  const body = (
    <>
      <Badge Icon={Icon} tint={tint} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h5" component="p" sx={{ lineHeight: 1.15 }}>{value}</Typography>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
      </Box>
    </>
  );
  const sx = { p: 2, display: 'flex', gap: 1.5, alignItems: 'flex-start', justifyContent: 'flex-start', textAlign: 'left', width: '100%', height: '100%' };
  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
      {to ? <ButtonBase component={RouterLink} to={to} sx={{ ...sx, '&:hover, &.Mui-focusVisible': { bgcolor: '#F3F8FA' } }}>{body}</ButtonBase> : <Box sx={sx}>{body}</Box>}
    </Paper>
  );
}

export default function OverviewPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<PlatformOverview>({
    queryKey: ['platform', 'overview'], queryFn: () => api.get('/platform/overview').then((r) => r.data), refetchInterval: 60_000,
  });
  const orgs = useQuery<OrgSummary[]>({
    queryKey: ['platform', 'organisations'], queryFn: () => api.get('/platform/organisations').then((r) => r.data), refetchInterval: 60_000,
  });
  const dismiss = useMutation({
    mutationFn: (id: number) => api.post(`/platform/requests/${id}/dismiss`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;

  const { counts } = data;
  const lapsed = counts.trial_ended + counts.overdue;
  const go = (to: string, text: string, main = false) => <Button size="small" variant={main ? 'contained' : 'outlined'} component={RouterLink} to={to} sx={{ whiteSpace: 'nowrap' }}>{text}</Button>;

  const setup = [data.email_enabled, data.published_plans > 0, data.payment_instructions_set];
  const setupDone = setup.filter(Boolean).length;
  const tasks: Task[] = data.requests.map((r) => ({
    key: `r${r.id}`, Icon: ShoppingBagIcon, tint: YELLOW,
    title: `${r.organisation_name} wants the ${r.plan_name} plan for ${plural(r.months, 'month')}`,
    text: `${r.note ? `${r.requested_by ?? 'They'} wrote: “${r.note}” ` : ''}Once their money arrives, record the payment on their account and the plan starts.`,
    action: <><Button size="small" onClick={() => dismiss.mutate(r.id)} disabled={dismiss.isPending}>Dismiss</Button>{go(`/organisations/${r.organisation_id}`, 'Open account', true)}</>,
  }));
  if (lapsed > 0) tasks.push({
    key: 'lapsed', Icon: AccessTimeIcon, tint: AMBER, title: `${plural(lapsed, 'organisation')} ${lapsed === 1 ? 'has' : 'have'} run out of time`,
    text: 'Their accounts are view-only until they pay. Follow up with them, record a payment or give them more time.', action: go('/organisations?show=lapsed', 'Review them', true),
  });
  if (!data.email_enabled) tasks.push({
    key: 'email', Icon: MailIcon, tint: BLUE, title: 'Turn on email',
    text: "Until you do, addresses aren't checked and nobody can reset a forgotten password. Do this before real customers join.", action: go('/email', 'See how'),
  });
  if (data.published_plans === 0) tasks.push({
    key: 'plans', Icon: SellIcon, tint: BLUE, title: 'Set your prices and publish your plans',
    text: "Customers can't upgrade yet. Three starter plans are ready with example prices for you to change.", action: go('/plans', 'Set up plans'),
  });
  if (!data.payment_instructions_set) tasks.push({
    key: 'pay', Icon: AccountBalanceIcon, tint: BLUE, title: 'Tell customers how to pay you',
    text: 'Add your bank details so customers see them when they ask for a plan.', action: go('/plans', 'Add details'),
  });

  return (
    <Box>
      <Box component="section" sx={{ bgcolor: NAVY, color: '#fff', mx: { xs: -2, sm: -3 }, mt: { xs: -2, sm: -3 }, px: { xs: 2, sm: 3 }, pt: { xs: 2, md: 3 }, pb: { xs: 3, md: 4 }, mb: 2.5 }}>
        <Box sx={{ maxWidth: 1240, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '1fr 1fr' }, columnGap: 6, rowGap: 3, alignItems: 'end' }}>
          <Box>
            <Typography variant="h4" component="h1" sx={{ fontSize: { xs: 28, lg: 38 }, lineHeight: 1.12, textWrap: 'balance' }}>
              {greeting()}. {tasks.length ? `${plural(tasks.length, 'thing')} ${tasks.length === 1 ? 'is' : 'are'} waiting for you.` : 'Nothing is waiting for you.'}
            </Typography>
            <Typography sx={{ color: '#C9D8E4', mt: 2, maxWidth: '58ch' }}>
              You're signed in as {user?.full_name}, the platform manager. From here you run VCMS itself: who uses it, what they pay and how long
              they have left. You can see how many shipments a customer handles, but never the shipments themselves, their documents or clients.
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mt: 2.5 }}>
              <Button variant="contained" component={RouterLink} to="/organisations" sx={{ bgcolor: CRANE, color: NAVY, '&:hover': { bgcolor: '#FFD769' } }}>See organisations</Button>
              <Button variant="outlined" component={RouterLink} to="/plans" sx={{ color: '#fff', borderColor: 'rgba(255,255,255,.5)', '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,.08)' } }}>Plans and prices</Button>
              <Link component={RouterLink} to="/guide" sx={{ color: '#fff', textDecorationColor: 'rgba(255,255,255,.5)', ml: 0.5 }}>How it all works</Link>
            </Box>
          </Box>
          <Yard orgs={orgs.data ?? []} />
        </Box>
      </Box>

      <Box sx={{ maxWidth: 1240 }}>
        {dismiss.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(dismiss.error)}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '1.35fr 1fr 1fr 1.1fr' }, gap: { xs: 1.5, sm: 2.5 }, mb: 2.5 }}>
          <Figure Icon={PaymentsIcon} tint={YELLOW} value={naira(data.recurring_ngn)} label="expected each month from paying customers" />
          <Figure Icon={CheckCircleIcon} tint="#D9F0E4" value={counts.active} label={`paying, of ${plural(counts.total, 'organisation')}`} to="/organisations?show=active" />
          <Figure Icon={HourglassTopIcon} tint={BLUE} value={counts.trial} label="on a free trial" to="/organisations?show=trial" />
          <Figure Icon={GroupsIcon} tint={BLUE} value={data.active_users_30d} label="people active in the last 30 days" />
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.8fr) minmax(0, 1fr)' }, columnGap: 2.5, alignItems: 'start' }}>
          <Box sx={{ minWidth: 0 }}>
            <Panel title="What to do next" action={setupDone < setup.length && (
              <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                <Typography variant="body2" color="text.secondary">Setup: {setupDone} of {setup.length} done</Typography>
                <Box aria-hidden sx={{ display: 'flex', gap: '3px', mt: 0.5 }}>{setup.map((_, i) => <Box key={i} sx={{ flex: 1, height: 6, borderRadius: '2px', bgcolor: i < setupDone ? 'primary.main' : '#D5DFE5' }} />)}</Box>
              </Box>
            )}>
              {tasks.length === 0 && <Typography color="text.secondary">You're up to date. New plan requests and ended trials will show up here.</Typography>}
              {tasks.map((t) => <TaskRow key={t.key} t={t} />)}
            </Panel>
            <Panel title="Time left" note="Each bar is how long a customer's trial or paid period still has to run. The ones ending first are at the top, so you know who to call.">
              {data.schedule.length ? <Schedule rows={data.schedule} /> : <Typography color="text.secondary">Customers appear here as soon as they sign up.</Typography>}
            </Panel>
          </Box>
          <Panel title="Last six months">
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)', lg: '1fr' }, alignItems: 'end', gap: 3.5 }}>
              <Trend title="Subscription money received" data={data.trend} field="revenue" format={naira} />
              <Trend title="New organisations" data={data.trend} field="signups" />
              <Trend title="Shipments added by customers" data={data.trend} field="shipments" />
            </Box>
          </Panel>
        </Box>
      </Box>
    </Box>
  );
}
