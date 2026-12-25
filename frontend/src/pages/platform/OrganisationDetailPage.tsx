import { useState, type ReactNode } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Link,
  MenuItem, Paper, Snackbar, TextField, Typography,
} from '@mui/material';
import BlockIcon from '@mui/icons-material/Block';
import CheckIcon from '@mui/icons-material/Check';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import MoreTimeIcon from '@mui/icons-material/MoreTime';
import PaymentsIcon from '@mui/icons-material/Payments';
import PhonelinkEraseIcon from '@mui/icons-material/PhonelinkErase';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { api } from '../../services/api';
import type { OrgDetail, PlanAdmin } from '../../types';
import { CRANE } from '../../theme';
import { Badge, Banner, PAGE, PAINT, PersonCircle, TINT, steel, yellowButton, type IconType } from '../../components/platform/look';
import { Panel, STATUS, ago, day, errorText, naira, plural, timeLeft } from '../../components/platform/shared';

type Action = 'payment' | 'trial' | 'plan' | 'seats' | 'suspend' | 'reactivate' | 'void' | 'phone';
type Call = { method: 'post' | 'patch'; path: string; body?: object; done: string };

const METHODS: Record<string, string> = { bank_transfer: 'Bank transfer', cash: 'Cash', card: 'Card', other: 'Other' };

function historyText(action: string, c: OrgDetail['history'][number]['changes']): string {
  const v = c ?? {};
  switch (action.replace('platform.', '')) {
    case 'suspended': return 'Suspended the organisation';
    case 'reactivated': return 'Reactivated the organisation';
    case 'extra_seats_changed': return `Changed extra seats from ${v.from} to ${v.to}`;
    case 'plan_changed': return `Changed the plan from ${v.from} to ${v.to}`;
    case 'trial_extended': return `Extended the trial by ${plural(Number(v.days), 'day')}, to ${day(String(v.to))}`;
    case 'payment_recorded': return `Recorded ${naira(Number(v.amount))} for ${v.plan}, paid up to ${day(String(v.to))}`;
    case 'payment_voided': return `Voided the ${naira(Number(v.amount))} payment for ${v.plan}`;
    case 'owner_two_factor_reset': return 'Reset two-factor login for the owner';
    case 'request_dismissed': return `Dismissed the request for ${v.plan}`;
    default: return action;
  }
}

function situation(o: OrgDetail): string {
  const end = o.access_ends_at ? `${day(o.access_ends_at)} (${timeLeft(o.access_ends_at)})` : '';
  switch (o.status) {
    case 'active': return `Paying for the ${o.plan_name} plan. Paid up to ${end}.`;
    case 'trial': return `On a trial until ${end}. Next step: agree a plan with them, then record their payment.`;
    case 'trial_ended': return `The trial finished on ${end}. Their account is view-only. Record a payment or extend the trial to open it up again.`;
    case 'overdue': return `The paid period finished on ${end}. Their account is view-only. Record a renewal to open it up again.`;
    case 'suspended': return 'Nobody in this organisation can sign in. Their records are safe and return when you reactivate.';
  }
}

function ActionRow({ title, text, Icon, tint = TINT.blue, children }: { title: string; text: string; Icon: IconType; tint?: string; children: ReactNode }) {
  return (
    <Box sx={{ py: 1.75, borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1.5 }}>
      <Badge Icon={Icon} tint={tint} />
      <Box>
        <Typography sx={{ fontWeight: 650 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{text}</Typography>
        {children}
      </Box>
    </Box>
  );
}

function Fact({ title, value, children }: { title: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="body2" color="text.secondary">{title}</Typography>
      <Typography variant="h5" component="p" sx={{ fontSize: 22, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{value}</Typography>
      {children}
    </Paper>
  );
}

const COVERED: Record<OrgDetail['status'], string> = { active: 'Paid up to', trial: 'Free trial until', trial_ended: 'Trial ended on', overdue: 'Paid period ended on', suspended: 'Time ran to' };

/** The customer's own container, hanging from the crane, with the time they have left painted on it. */
function HangingContainer({ org }: { org: OrgDetail }) {
  const { Icon, label } = STATUS[org.status];
  const time = org.access_ends_at ? timeLeft(org.access_ends_at) : 'No end date';
  return (
    <Box sx={{ maxWidth: 520, width: '100%', justifySelf: { md: 'end' } }}>
      <Box aria-hidden sx={{ height: 8, bgcolor: CRANE, borderRadius: '1px', width: '46%', mx: 'auto', position: 'relative', mt: 1 }}>
        <Box sx={{ position: 'absolute', left: 12, right: 12, top: 8, height: 14, borderLeft: '2px solid #fff', borderRight: '2px solid #fff' }} />
      </Box>
      <Box sx={{ ...steel, bgcolor: PAINT[org.status], mt: '14px', px: 2.5, py: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h5" component="p" sx={{ fontSize: { xs: 24, lg: 30 }, lineHeight: 1.15 }}>{time[0].toUpperCase() + time.slice(1)}</Typography>
          {org.access_ends_at && <Typography sx={{ fontWeight: 500 }}>{COVERED[org.status]} {day(org.access_ends_at)}</Typography>}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 700 }}><Icon sx={{ fontSize: 20 }} />{label}</Box>
      </Box>
    </Box>
  );
}

function ActionDialog({ action, org, plans, busy, error, onClose, onRun }: {
  action: Action; org: OrgDetail; plans: PlanAdmin[]; busy: boolean; error: string; onClose: () => void; onRun: (c: Call) => void;
}) {
  const first = org.open_request?.plan_id ?? org.plan_id ?? plans[0]?.id ?? 0;
  const [planId, setPlanId] = useState(first);
  const [months, setMonths] = useState(String(org.open_request?.months ?? 1));
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [days, setDays] = useState('14');
  const [seats, setSeats] = useState(String(org.extra_seats));
  const plan = plans.find((p) => p.id === planId);
  const suggested = plan ? String(plan.price_ngn * (Number(months) || 0)) : '';
  const base = `/platform/organisations/${org.id}`;

  const planField = (
    <TextField select fullWidth label="Plan" value={planId} onChange={(e) => setPlanId(Number(e.target.value))} margin="dense">
      {plans.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}, {naira(p.price_ngn)} a month, {plural(p.seat_limit, 'seat')}{p.is_published ? '' : ' (not published)'}</MenuItem>)}
    </TextField>
  );
  const num = (label: string, value: string, set: (v: string) => void, helperText?: string) => (
    <TextField fullWidth margin="dense" type="number" label={label} value={value} onChange={(e) => set(e.target.value)} helperText={helperText} inputProps={{ min: 0 }} />
  );
  const newSeats = (plan && org.plan_id !== planId ? plan.seat_limit : org.total_seats - org.extra_seats) + (action === 'plan' ? org.extra_seats : 0);

  const D: Record<Action, { title: string; button: string; danger?: boolean; ok?: boolean; content: ReactNode; call: Call }> = {
    payment: {
      title: `Record a payment from ${org.name}`, button: 'Record payment',
      ok: !!plan && Number(months) >= 1 && Number(amount ?? suggested) > 0,
      call: { method: 'post', path: `${base}/payments`, body: { plan_id: planId, months: Number(months), amount_ngn: amount ?? suggested, method, reference: reference || null }, done: 'Payment recorded' },
      content: <>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Only record money you have received. The plan applies straight away, and the new time is added after {org.access_ends_at && new Date(org.access_ends_at) > new Date() ? `${day(org.access_ends_at)}, so they lose no days` : 'today'}.
        </Typography>
        {planField}
        {num('Months paid for', months, setMonths)}
        {num('Amount received (₦)', amount ?? suggested, setAmount, 'Filled in from the plan price. Change it if you agreed something else.')}
        <TextField select fullWidth margin="dense" label="How they paid" value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(METHODS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField fullWidth margin="dense" label="Reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />
      </>,
    },
    trial: {
      title: 'Extend the trial', button: 'Extend trial', ok: Number(days) >= 1 && Number(days) <= 90,
      call: { method: 'post', path: `${base}/extend-trial`, body: { days: Number(days) }, done: 'Trial extended' },
      content: <>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Extra days are added to the current end date, or counted from today if the trial is already over.</Typography>
        {num('Days to add', days, setDays, 'Between 1 and 90')}
      </>,
    },
    plan: {
      title: 'Change the plan', button: 'Change plan', ok: !!plan && planId !== org.plan_id,
      call: { method: 'patch', path: base, body: { plan_id: planId }, done: 'Plan changed' },
      content: <>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>This changes the seats they get, not how long they have paid for. To move them to a plan and add time, record a payment instead.</Typography>
        {planField}
        {org.seats_used > newSeats && <Alert severity="warning" sx={{ mt: 1 }}>They use {plural(org.seats_used, 'seat')} and this plan gives {newSeats}. Nobody is removed, but they can't invite anyone until they are under the limit.</Alert>}
      </>,
    },
    seats: {
      title: 'Change extra seats', button: 'Save seats', ok: seats !== '' && Number(seats) >= 0 && Number(seats) !== org.extra_seats,
      call: { method: 'patch', path: base, body: { extra_seats: Number(seats) }, done: 'Seats saved' },
      content: <>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{org.plan_name} includes {plural(org.total_seats - org.extra_seats, 'seat')}. Extra seats are added on top.</Typography>
        {num('Extra seats', seats, setSeats, `Total: ${org.total_seats - org.extra_seats + (Number(seats) || 0)}`)}
      </>,
    },
    suspend: {
      title: `Suspend ${org.name}?`, button: 'Suspend', danger: true,
      call: { method: 'patch', path: base, body: { is_active: false }, done: 'Organisation suspended' },
      content: <Typography>All {plural(org.members.length, 'person').replace('persons', 'people')} in it will be locked out immediately. Nothing is deleted, and you can reactivate them at any time.</Typography>,
    },
    reactivate: {
      title: `Reactivate ${org.name}?`, button: 'Reactivate',
      call: { method: 'patch', path: base, body: { is_active: true }, done: 'Organisation reactivated' },
      content: <Typography>Everyone in it can sign in again straight away.</Typography>,
    },
    phone: {
      title: 'Reset the owner\'s two-factor login?', button: 'Reset', danger: true,
      call: { method: 'post', path: `${base}/reset-owner-two-factor`, done: 'Two-factor login reset' },
      content: <Typography>Only do this if you are sure you are talking to the real owner, for example by calling the number you know. They still need their password, are told by email, and set up a new phone at the next sign-in.</Typography>,
    },
    void: {
      title: 'Void the latest payment?', button: 'Void payment', danger: true,
      call: { method: 'post', path: `${base}/payments/${org.voidable_payment_id}/void`, done: 'Payment voided' },
      content: <Typography>Use this if it was recorded by mistake. The plan and end date go back to what the payment before it set. The voided payment stays in the list so there is always a record.</Typography>,
    },
  };
  const d = D[action];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{d.title}</DialogTitle>
      <DialogContent>{error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}{d.content}</DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" color={d.danger ? 'error' : 'primary'} disabled={busy || d.ok === false} onClick={() => onRun(d.call)}>{d.button}</Button>
      </DialogActions>
    </Dialog>
  );
}

export default function OrganisationDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [toast, setToast] = useState('');
  const { data: org, isLoading, error } = useQuery<OrgDetail>({
    queryKey: ['platform', 'organisation', id], queryFn: () => api.get(`/platform/organisations/${id}`).then((r) => r.data),
  });
  const plans = useQuery<PlanAdmin[]>({ queryKey: ['platform', 'plans'], queryFn: () => api.get('/platform/plans').then((r) => r.data) });
  const run = useMutation({
    mutationFn: (c: Call) => api[c.method]<OrgDetail>(c.path, c.body),
    onSuccess: (_, c) => { qc.invalidateQueries({ queryKey: ['platform'] }); setAction(null); setToast(c.done); },
  });
  const open = (a: Action) => { run.reset(); setAction(a); };

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !org) return <Alert severity="error">{errorText(error)}</Alert>;
  const suspended = org.status === 'suspended';

  return (
    <Box>
      <Banner title={org.name} above={<Link component={RouterLink} to="/organisations" variant="body2" sx={{ color: '#fff', textDecorationColor: 'rgba(255,255,255,.5)' }}>All organisations</Link>}
        aside={<HangingContainer org={org} />} actions={<Button variant="contained" sx={yellowButton} onClick={() => open('payment')}>Record payment</Button>}>
        {situation(org)}
      </Banner>

      <Box sx={{ maxWidth: PAGE }}>
      {org.open_request && (
        <Alert severity="info" sx={{ mb: 2.5 }} action={<Button color="inherit" size="small" onClick={() => open('payment')}>Record payment</Button>}>
          {org.open_request.requested_by ?? 'The owner'} asked for the {org.open_request.plan_name} plan for {plural(org.open_request.months, 'month')} on {day(org.open_request.created_at)}.
          {org.open_request.note && <> They wrote: “{org.open_request.note}”</>}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, 1fr)' }, gap: { xs: 1.5, sm: 2.5 }, mb: 2.5 }}>
        <Fact title="Plan" value={org.plan_name}>
          <Typography variant="body2" color="text.secondary">{org.plan_price_ngn != null ? `${naira(org.plan_price_ngn)} a month` : 'No plan chosen yet. The trial includes everything.'}</Typography>
        </Fact>
        <Fact title="Seats used" value={`${org.seats_used} of ${org.total_seats}`}>
          <LinearProgress variant="determinate" value={Math.min(100, (org.seats_used / org.total_seats) * 100)} sx={{ height: 8, borderRadius: 1, my: 0.75 }} aria-label="Seats used" />
          <Typography variant="body2" color="text.secondary">Pending invites count as seats.{org.extra_seats > 0 && ` Includes ${org.extra_seats} extra.`}</Typography>
        </Fact>
        <Fact title="Shipments added this month" value={org.shipments_this_month}>
          <Typography variant="body2" color="text.secondary">{org.shipments_total} in total</Typography>
        </Fact>
        <Fact title="Last active" value={ago(org.last_active_at).replace(/^./, (c) => c.toUpperCase())}>
          <Typography variant="body2" color="text.secondary">Joined {day(org.created_at)}</Typography>
        </Fact>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 340px' }, gap: 2.5, alignItems: 'start' }}>
        <Box sx={{ minWidth: 0 }}>
          {org.plan_features.length > 0 && (
            <Panel title={`What ${org.plan_name} includes`}>
              <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
                {org.plan_features.map((f) => <Box component="li" key={f} sx={{ display: 'flex', gap: 1 }}><CheckIcon sx={{ fontSize: 20, color: '#1B7F4B', mt: '2px' }} />{f}</Box>)}
              </Box>
            </Panel>
          )}
          <Panel title="Payments to you" note="What this customer has paid for their subscription.">
            {org.payments.length === 0 && <Typography color="text.secondary">No payments yet. Record one when their money arrives.</Typography>}
            {org.payments.map((p) => (
              <Box key={p.id} sx={{ display: 'flex', gap: 1.5, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                <Badge Icon={PaymentsIcon} tint={p.voided_at ? TINT.grey : TINT.green} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 650, ...(p.voided_at && { textDecoration: 'line-through', color: 'text.secondary' }) }}>{naira(p.amount_ngn)} for {p.plan_name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {p.voided_at ? `Voided on ${day(p.voided_at)}` : `Covers ${day(p.period_start)} to ${day(p.period_end)}`}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{METHODS[p.method]} on {day(p.paid_at)}{p.reference && `, ref ${p.reference}`}</Typography>
                </Box>
                {p.id === org.voidable_payment_id && <Button size="small" color="error" onClick={() => open('void')} sx={{ alignSelf: 'center' }}>Void</Button>}
              </Box>
            ))}
          </Panel>

          <Panel title="People" note="The owner manages their own team. This list is here so you know who to contact.">
            {org.members.map((m) => (
              <Box key={m.id} sx={{ display: 'flex', flexWrap: { xs: 'wrap', sm: 'nowrap' }, columnGap: 1.5, alignItems: 'center', py: 1.25, borderTop: '1px solid', borderColor: 'divider', opacity: m.is_active ? 1 : 0.7 }}>
                <PersonCircle name={m.full_name} />
                <Box sx={{ minWidth: 0, flex: { xs: '1 1 calc(100% - 52px)', sm: 1 } }}>
                  <Typography sx={{ fontWeight: 650 }}>{m.full_name}</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{m.email}</Typography>
                </Box>
                <Box sx={{ textAlign: { sm: 'right' }, flexShrink: 0, pl: { xs: '52px', sm: 0 }, display: { xs: 'flex', sm: 'block' }, gap: 1.5 }}>
                  <Typography variant="body2" sx={{ textTransform: 'capitalize', fontWeight: m.role === 'owner' ? 650 : 400 }}>{m.role}{!m.is_active && ' (disabled)'}</Typography>
                  <Typography variant="body2" color="text.secondary">Active {ago(m.last_active_at)}</Typography>
                </Box>
              </Box>
            ))}
          </Panel>
        </Box>

        <Box>
          <Panel title="Manage this account">
            {org.status !== 'active' && <ActionRow Icon={MoreTimeIcon} title="Extend the trial" text="Give them more time to decide, for free."><Button variant="outlined" size="small" onClick={() => open('trial')}>Extend trial</Button></ActionRow>}
            <ActionRow Icon={SwapHorizIcon} title="Change the plan" text="Switch tier without adding time."><Button variant="outlined" size="small" onClick={() => open('plan')}>Change plan</Button></ActionRow>
            <ActionRow Icon={GroupAddIcon} title="Extra seats" text="Allow more people than the plan includes."><Button variant="outlined" size="small" onClick={() => open('seats')}>Change seats</Button></ActionRow>
            {org.members.some((m) => m.role === 'owner' && m.two_factor_enabled) && <ActionRow Icon={PhonelinkEraseIcon} title="Owner lost their phone" text="Turns off their two-factor login so they can set it up again."><Button variant="outlined" size="small" onClick={() => open('phone')}>Reset two-factor</Button></ActionRow>}
            <ActionRow Icon={suspended ? LockOpenIcon : BlockIcon} tint={suspended ? TINT.green : TINT.red} title={suspended ? 'Reactivate' : 'Suspend'} text={suspended ? 'Let everyone sign in again.' : STATUS.suspended.meaning}>
              {suspended ? <Button variant="outlined" size="small" onClick={() => open('reactivate')}>Reactivate</Button>
                : <Button variant="outlined" size="small" color="error" onClick={() => open('suspend')}>Suspend</Button>}
            </ActionRow>
          </Panel>
          <Panel title="What you've done here">
            {org.history.length === 0 && <Typography variant="body2" color="text.secondary">Every change you make to this account is listed here.</Typography>}
            <Box component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }}>
              {org.history.map((h, i) => (
                <Box component="li" key={h.id} sx={{ position: 'relative', pl: 2.75, pb: i === org.history.length - 1 ? 0 : 2,
                  '&::before': { content: '""', position: 'absolute', left: 0, top: 6, width: 10, height: 10, borderRadius: '2px', bgcolor: 'primary.main' },
                  ...(i < org.history.length - 1 && { '&::after': { content: '""', position: 'absolute', left: 4, top: 18, bottom: -4, width: '2px', bgcolor: 'divider' } }) }}>
                  <Typography variant="body2">{historyText(h.action, h.changes)}</Typography>
                  <Typography variant="body2" color="text.secondary">{day(h.created_at)}{h.by && ` by ${h.by}`}</Typography>
                </Box>
              ))}
            </Box>
          </Panel>
        </Box>
      </Box>
      </Box>

      {action && plans.data && <ActionDialog key={action} action={action} org={org} plans={plans.data} busy={run.isPending} error={run.isError ? errorText(run.error) : ''} onClose={() => setAction(null)} onRun={(c) => run.mutate(c)} />}
      <Snackbar open={!!toast} autoHideDuration={4000} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}
