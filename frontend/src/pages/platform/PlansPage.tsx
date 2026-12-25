import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Paper,
  Snackbar, Switch, TextField, Typography,
} from '@mui/material';
import { api } from '../../services/api';
import type { PlanAdmin, PlatformSettings } from '../../types';
import { Panel, errorText, naira, plural } from '../../components/platform/shared';

function PlanDialog({ plan, onClose, onSaved }: { plan: PlanAdmin | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState(plan?.name ?? '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const [price, setPrice] = useState(plan ? String(plan.price_ngn) : '');
  const [seats, setSeats] = useState(plan ? String(plan.seat_limit) : '1');
  const [features, setFeatures] = useState(plan?.features.join('\n') ?? '');
  const [published, setPublished] = useState(plan?.is_published ?? false);
  const save = useMutation({
    mutationFn: () => {
      const body = { name, description, price_ngn: price, seat_limit: Number(seats), is_published: published, features: features.split('\n').map((f) => f.trim()).filter(Boolean) };
      return plan ? api.put(`/platform/plans/${plan.id}`, body) : api.post('/platform/plans', body);
    },
    onSuccess: () => onSaved('Plan saved'),
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{plan ? `Edit ${plan.name}` : 'New plan'}</DialogTitle>
      <DialogContent>
        {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
        {!!plan?.organisations && <Alert severity="info" sx={{ mb: 1 }}>{plural(plan.organisations, 'organisation')} on this plan. Seat changes reach them straight away. A new price applies from their next payment.</Alert>}
        <TextField fullWidth margin="dense" label="Name" value={name} onChange={(e) => setName(e.target.value)} inputProps={{ maxLength: 50 }} />
        <TextField fullWidth margin="dense" label="Who it is for" value={description} onChange={(e) => setDescription(e.target.value)} inputProps={{ maxLength: 255 }} />
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
          <TextField margin="dense" type="number" label="Price per month (₦)" value={price} onChange={(e) => setPrice(e.target.value)} inputProps={{ min: 0 }} />
          <TextField margin="dense" type="number" label="Seats included" value={seats} onChange={(e) => setSeats(e.target.value)} inputProps={{ min: 1 }} />
        </Box>
        <TextField fullWidth margin="dense" multiline minRows={3} label="What it includes, one per line" value={features} onChange={(e) => setFeatures(e.target.value)}
          helperText="Shown to customers as a description. Only the seat limit is enforced by the system." />
        <FormControlLabel control={<Switch checked={published} onChange={(e) => setPublished(e.target.checked)} />} label="Published, so customers can see and request it" />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={save.isPending || !name.trim() || price === '' || Number(seats) < 1} onClick={() => save.mutate()}>Save plan</Button>
      </DialogActions>
    </Dialog>
  );
}

function PaymentDetails({ onSaved }: { onSaved: (msg: string) => void }) {
  const qc = useQueryClient();
  const { data } = useQuery<PlatformSettings>({ queryKey: ['platform', 'settings'], queryFn: () => api.get('/platform/settings').then((r) => r.data) });
  const [form, setForm] = useState<PlatformSettings | null>(null);
  useEffect(() => { if (data) setForm((f) => f ?? data); }, [data]);
  const save = useMutation({
    mutationFn: () => api.put('/platform/settings', form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['platform'] }); onSaved('Payment details saved'); },
  });
  if (!form) return null;
  return (
    <Panel title="How customers pay you" note="Customers see this on their Billing page once they ask for a plan. VCMS doesn't collect money itself yet: customers pay you directly, then you record it on their account.">
      {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
      <TextField fullWidth multiline minRows={3} margin="dense" label="Payment instructions" placeholder="Bank, account name, account number, and what to put as the reference"
        value={form.payment_instructions} onChange={(e) => setForm({ ...form, payment_instructions: e.target.value })} inputProps={{ maxLength: 2000 }} />
      <TextField fullWidth margin="dense" label="Contact for billing questions" placeholder="Phone, WhatsApp or email"
        value={form.support_contact} onChange={(e) => setForm({ ...form, support_contact: e.target.value })} inputProps={{ maxLength: 255 }} />
      <Button variant="contained" sx={{ mt: 1 }} disabled={save.isPending} onClick={() => save.mutate()}>Save payment details</Button>
    </Panel>
  );
}

export default function PlansPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<PlanAdmin | null | undefined>(undefined);
  const [toast, setToast] = useState('');
  const { data, isLoading, error } = useQuery<PlanAdmin[]>({ queryKey: ['platform', 'plans'], queryFn: () => api.get('/platform/plans').then((r) => r.data) });
  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;

  return (
    <Box sx={{ maxWidth: 1120 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
        <Typography variant="h4" component="h1">Plans</Typography>
        <Button variant="contained" onClick={() => setEditing(null)}>New plan</Button>
      </Box>
      <Typography color="text.secondary" sx={{ maxWidth: '72ch', mt: 0.5, mb: 3 }}>
        What you sell. Change a plan here and it changes for everyone on it. Customers only see plans you publish.
      </Typography>
      {!data.some((p) => p.is_published) && <Alert severity="warning" sx={{ mb: 2.5 }}>None of these are published. The prices are examples, so set your own before you publish.</Alert>}

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 2, mb: 2.5 }}>
        {data.map((p) => (
          <Paper key={p.id} variant="outlined" sx={{ p: 2.5, display: 'flex', flexDirection: 'column', borderStyle: p.is_published ? 'solid' : 'dashed' }}>
            <Typography variant="h6" component="h2">{p.name}</Typography>
            <Typography variant="body2" color="text.secondary">{p.description}</Typography>
            <Typography sx={{ fontSize: 26, fontWeight: 700, mt: 1.5 }}>{naira(p.price_ngn)}</Typography>
            <Typography variant="body2" color="text.secondary">a month, {plural(p.seat_limit, 'seat')}</Typography>
            <Box component="ul" sx={{ pl: 2.5, my: 1.5, fontSize: 14, flex: 1 }}>{p.features.map((f) => <li key={f}>{f}</li>)}</Box>
            <Typography variant="body2" sx={{ mb: 1.5 }}>{p.is_published ? 'Published' : 'Not published'}, {plural(p.organisations, 'organisation')} on it</Typography>
            <Button variant="outlined" onClick={() => setEditing(p)}>Edit {p.name}</Button>
          </Paper>
        ))}
      </Box>

      <PaymentDetails onSaved={setToast} />
      {editing !== undefined && <PlanDialog plan={editing} onClose={() => setEditing(undefined)} onSaved={(m) => { qc.invalidateQueries({ queryKey: ['platform'] }); setEditing(undefined); setToast(m); }} />}
      <Snackbar open={!!toast} autoHideDuration={4000} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}
