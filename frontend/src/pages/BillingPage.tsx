import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, Paper, TextField, Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import GroupsIcon from '@mui/icons-material/Groups';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { NAME } from '../components/Brand';
import { api } from '../services/api';
import type { Billing, Plan } from '../types';
import { CRANE } from '../theme';
import { Badge, Banner, Hanging, PAGE, PAINT, TINT, steel } from '../components/platform/look';
import { Panel, STATUS, day, errorText, naira, plural, timeLeft } from '../components/platform/shared';

const PERIODS = [1, 3, 6, 12];

function standing({ organisation: o }: Billing): string {
  const end = o.access_ends_at ? `${day(o.access_ends_at)} (${timeLeft(o.access_ends_at)})` : '';
  if (o.status === 'active') return `You're on the ${o.plan_name} plan, paid up to ${end}.`;
  if (o.status === 'trial') return `You're on the free trial until ${end}. It includes everything. Choose a plan below to carry on after that.`;
  if (o.status === 'overdue') return `Your ${o.plan_name} plan ran out on ${end}. You can still view everything, but not add or change records. Choose a plan below to renew.`;
  return `Your free trial finished on ${end}. You can still view everything, but not add or change records. Choose a plan below to carry on.`;
}

export default function BillingPage() {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<Plan | null>(null);
  const [months, setMonths] = useState(1);
  const [note, setNote] = useState('');
  const { data, isLoading, error } = useQuery<Billing>({ queryKey: ['billing'], queryFn: () => api.get('/billing').then((r) => r.data) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['billing'] });
  const request = useMutation({
    mutationFn: () => api.post('/billing/requests', { plan_id: choice!.id, months, note: note.trim() || null }),
    onSuccess: () => { refresh(); setChoice(null); window.scrollTo({ top: 0 }); },
  });
  const cancel = useMutation({ mutationFn: (id: number) => api.delete(`/billing/requests/${id}`), onSuccess: refresh });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;
  const { organisation: org, open_request: req } = data;

  return (
    <Box>
      <Banner title="Billing" aside={<Hanging paint={PAINT[org.status]} Icon={STATUS[org.status].Icon} label={org.status === 'active' ? org.plan_name : STATUS[org.status].label}
        big={org.access_ends_at ? timeLeft(org.access_ends_at) : 'No end date'} small={org.access_ends_at && day(org.access_ends_at)} />}>{standing(data)}</Banner>
      <Box sx={{ maxWidth: PAGE }}>
      {cancel.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(cancel.error)}</Alert>}

      {req && (
        <Panel title={`You asked for the ${req.plan_name} plan for ${plural(req.months, 'month')}`}
          badge={<Badge Icon={PaymentsIcon} tint={TINT.yellow} />} action={<Button size="small" onClick={() => cancel.mutate(req.id)} disabled={cancel.isPending}>Cancel request</Button>}>
          <Typography sx={{ mb: 1 }}>Your plan starts as soon as we confirm your payment.</Typography>
          {data.payment_instructions ? <Paper variant="outlined" sx={{ p: 2, whiteSpace: 'pre-wrap', bgcolor: 'background.default' }}>{data.payment_instructions}</Paper>
            : <Typography color="text.secondary">We'll contact you with payment details.</Typography>}
        </Panel>
      )}

      <Panel title="Your seats" badge={<Badge Icon={GroupsIcon} tint={TINT.blue} />}>
        <Typography variant="body2">{data.seats_used} of {plural(org.total_seats, 'seat')} used</Typography>
        <LinearProgress variant="determinate" value={Math.min(100, (data.seats_used / org.total_seats) * 100)} sx={{ height: 8, borderRadius: 1, my: 1, maxWidth: 420 }} aria-label="Seats used" />
        <Typography variant="body2" color="text.secondary">Each person in your team uses one seat, and so does each invite that hasn't been accepted yet.</Typography>
      </Panel>

      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>Plans</Typography>
      {data.plans.length === 0 && <Typography color="text.secondary" sx={{ mb: 3 }}>Plans aren't available yet. You can keep using your account as normal.</Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: 2.5, mb: 2.5 }}>
        {data.plans.map((p) => {
          const current = p.id === data.plan_id;
          const tooSmall = data.seats_used > p.seat_limit;
          return (
            <Paper key={p.id} variant="outlined" sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <Box sx={{ ...steel, borderRadius: 0, px: 2.5, py: 1.75, bgcolor: current ? CRANE : PAINT.trial, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                <Typography variant="h5" component="h3" sx={{ fontSize: 22, overflowWrap: 'anywhere' }}>{p.name}</Typography>
                {current && <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 14, fontWeight: 650, whiteSpace: 'nowrap' }}><CheckIcon sx={{ fontSize: 18 }} />Your plan</Box>}
              </Box>
              <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', flex: 1 }}>
              <Typography color="text.secondary">{p.description}</Typography>
              <Typography variant="h4" component="p" sx={{ mt: 1.5 }}>{naira(p.price_ngn)}</Typography>
              <Typography variant="body2" color="text.secondary">a month</Typography>
              <Box component="ul" sx={{ listStyle: 'none', p: 0, my: 2, flex: 1, display: 'grid', gap: 1, alignContent: 'start' }}>
                <Box component="li" sx={{ display: 'flex', gap: 1, fontWeight: 650 }}><GroupsIcon sx={{ fontSize: 20, color: 'primary.main', mt: '2px' }} />{plural(p.seat_limit, 'seat')}</Box>
                {p.features.map((f) => <Box component="li" key={f} sx={{ display: 'flex', gap: 1 }}><CheckIcon sx={{ fontSize: 20, color: '#1B7F4B', mt: '2px' }} />{f}</Box>)}
              </Box>
              {tooSmall && <Typography variant="body2" sx={{ mb: 1 }}>You use {data.seats_used} seats, more than this plan has.</Typography>}
              <Button variant={current ? 'outlined' : 'contained'} disabled={tooSmall} onClick={() => { request.reset(); setMonths(1); setNote(''); setChoice(p); }}>{current ? `Renew ${p.name}` : `Choose ${p.name}`}</Button>
              </Box>
            </Paper>
          );
        })}
      </Box>
      {data.support_contact && <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>Questions about billing? Contact {data.support_contact}</Typography>}

      <Panel title="Your payments" badge={<Badge Icon={ReceiptLongIcon} tint={TINT.green} />}>
        {data.payments.length === 0 && <Typography color="text.secondary">Payments you make for {NAME} will be listed here.</Typography>}
        {data.payments.map((p) => (
          <Box key={p.id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
            <Box><Typography sx={{ fontWeight: 600 }}>{p.plan_name}, {plural(p.months, 'month')}</Typography>
              <Typography variant="body2" color="text.secondary">Covers {day(p.period_start)} to {day(p.period_end)}</Typography></Box>
            <Box sx={{ textAlign: 'right' }}><Typography>{naira(p.amount_ngn)}</Typography><Typography variant="body2" color="text.secondary">{day(p.paid_at)}</Typography></Box>
          </Box>
        ))}
      </Panel>

      </Box>
      {choice && (
        <Dialog open onClose={() => setChoice(null)} fullWidth maxWidth="xs">
          <DialogTitle>Request the {choice.name} plan</DialogTitle>
          <DialogContent>
            {request.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(request.error)}</Alert>}
            <TextField select fullWidth margin="dense" label="Pay for" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
              {PERIODS.map((m) => <MenuItem key={m} value={m}>{plural(m, 'month')}</MenuItem>)}
            </TextField>
            <TextField fullWidth multiline minRows={2} margin="dense" label="Message (optional)" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 500 }} />
            <Typography sx={{ mt: 1.5, fontWeight: 600 }}>Total: {naira(choice.price_ngn * months)}</Typography>
            <Typography variant="body2" color="text.secondary">You won't be charged now. We'll show you how to pay, and any days you have left are kept.</Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setChoice(null)}>Cancel</Button>
            <Button variant="contained" disabled={request.isPending} onClick={() => request.mutate()}>Send request</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
