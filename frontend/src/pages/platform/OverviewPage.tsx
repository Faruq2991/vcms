import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, Typography } from '@mui/material';
import { api } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import type { PlatformOverview } from '../../types';
import { Panel, errorText, naira, plural } from '../../components/platform/shared';
import { Schedule } from '../../components/platform/Schedule';
import { Trend } from '../../components/platform/Trend';

function Task({ title, children, action }: { title: string; children: ReactNode; action: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: 2, justifyContent: 'space-between', alignItems: { sm: 'center' }, flexDirection: { xs: 'column', sm: 'row' }, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
      <Box><Typography sx={{ fontWeight: 600 }}>{title}</Typography><Typography variant="body2" color="text.secondary">{children}</Typography></Box>
      <Box sx={{ display: 'flex', gap: 1, flexShrink: 0 }}>{action}</Box>
    </Box>
  );
}

function Figure({ value, label }: { value: string | number; label: string }) {
  return (
    <Box sx={{ py: 1, pr: 2 }}>
      <Typography sx={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{value}</Typography>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
    </Box>
  );
}

export default function OverviewPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<PlatformOverview>({
    queryKey: ['platform', 'overview'], queryFn: () => api.get('/platform/overview').then((r) => r.data), refetchInterval: 60_000,
  });
  const dismiss = useMutation({
    mutationFn: (id: number) => api.post(`/platform/requests/${id}/dismiss`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;

  const { counts } = data;
  const lapsed = counts.trial_ended + counts.overdue;
  const calm = !data.requests.length && !lapsed && data.published_plans > 0 && data.payment_instructions_set && data.email_enabled;

  return (
    <Box sx={{ maxWidth: 1120 }}>
      <Typography variant="h4" component="h1">Platform overview</Typography>
      <Typography color="text.secondary" sx={{ maxWidth: '72ch', mt: 0.5, mb: 3 }}>
        You are signed in as {user?.full_name}, the platform manager. From here you run VCMS itself: who uses it, what they pay
        and how long they have left. You can see how many shipments a customer handles, but never the shipments themselves, their documents or
        clients. <Link component={RouterLink} to="/guide">Read how it all works</Link>
      </Typography>

      {dismiss.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(dismiss.error)}</Alert>}
      <Panel title="What to do next">
        {calm && <Typography color="text.secondary">Nothing is waiting for you. New plan requests and ended trials will show up here.</Typography>}
        {data.requests.map((r) => (
          <Task key={r.id} title={`${r.organisation_name} wants the ${r.plan_name} plan for ${plural(r.months, 'month')}`}
            action={<>
              <Button size="small" onClick={() => dismiss.mutate(r.id)} disabled={dismiss.isPending}>Dismiss</Button>
              <Button size="small" variant="contained" component={RouterLink} to={`/organisations/${r.organisation_id}`}>Open account</Button>
            </>}>
            {r.note ? `${r.requested_by ?? 'They'} wrote: “${r.note}” ` : ''}Once their money arrives, record the payment on their account and the plan starts.
          </Task>
        ))}
        {!data.email_enabled && (
          <Task title="Turn on email" action={<Button size="small" variant="contained" component={RouterLink} to="/email">See how</Button>}>
            Until you do, addresses aren't checked and nobody can reset a forgotten password. Do this before real customers join.
          </Task>
        )}
        {data.published_plans === 0 && (
          <Task title="Set your prices and publish your plans" action={<Button size="small" variant="contained" component={RouterLink} to="/plans">Set up plans</Button>}>
            Customers can't upgrade yet. Three starter plans are ready with example prices for you to change.
          </Task>
        )}
        {!data.payment_instructions_set && (
          <Task title="Tell customers how to pay you" action={<Button size="small" variant="contained" component={RouterLink} to="/plans">Add details</Button>}>
            Add your bank details so customers see them when they ask for a plan.
          </Task>
        )}
        {lapsed > 0 && (
          <Task title={`${plural(lapsed, 'organisation')} ${lapsed === 1 ? 'has' : 'have'} run out of time`} action={<Button size="small" variant="contained" component={RouterLink} to="/organisations?show=lapsed">Review them</Button>}>
            Their accounts are view-only until they pay. Follow up with them, record a payment or give them more time.
          </Task>
        )}
      </Panel>

      <Panel title="Where the business stands">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' } }}>
          <Figure value={counts.total} label={counts.total === 1 ? 'organisation' : 'organisations'} />
          <Figure value={counts.active} label="paying" />
          <Figure value={counts.trial} label="on trial" />
          <Figure value={naira(data.recurring_ngn)} label="expected each month from paying customers" />
          <Figure value={data.active_users_30d} label="people active in the last 30 days" />
        </Box>
      </Panel>

      <Panel title="Time left" note="Each bar is how long a customer's trial or paid period still has to run. The ones ending first are at the top, so you know who to call.">
        {data.schedule.length ? <Schedule rows={data.schedule} /> : <Typography color="text.secondary">Customers appear here as soon as they sign up.</Typography>}
      </Panel>

      <Panel title="Last six months">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 4 }}>
          <Trend title="New organisations" data={data.trend} field="signups" />
          <Trend title="Shipments added by customers" data={data.trend} field="shipments" />
          <Trend title="Subscription money received" data={data.trend} field="revenue" format={naira} />
        </Box>
      </Panel>
    </Box>
  );
}
