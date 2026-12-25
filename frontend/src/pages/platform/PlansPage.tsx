import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Paper,
  Snackbar, Switch, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import GroupsIcon from '@mui/icons-material/Groups';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { api } from '../../services/api';
import { CRANE } from '../../theme';
import { NAME } from '../../components/Brand';
import { Banner, PAGE, steel, yellowButton } from '../../components/platform/look';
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
    <Panel title="How customers pay you" note={`Customers see this on their Billing page once they ask for a plan. ${NAME} doesn't collect money itself yet: customers pay you directly, then you record it on their account.`}>
      {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.3fr) minmax(0, 1fr)' }, gap: 3, alignItems: 'start' }}>
        <Box>
          <TextField fullWidth multiline minRows={4} margin="dense" label="Payment instructions" placeholder="Bank, account name, account number, and what to put as the reference"
            value={form.payment_instructions} onChange={(e) => setForm({ ...form, payment_instructions: e.target.value })} inputProps={{ maxLength: 2000 }} />
          <TextField fullWidth margin="dense" label="Contact for billing questions" placeholder="Phone, WhatsApp or email"
            value={form.support_contact} onChange={(e) => setForm({ ...form, support_contact: e.target.value })} inputProps={{ maxLength: 255 }} />
          <Button variant="contained" sx={{ mt: 1 }} disabled={save.isPending} onClick={() => save.mutate()}>Save payment details</Button>
        </Box>
        <Box sx={{ mt: 1, p: 2, borderRadius: 1.5, bgcolor: '#F3F8FA', border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>What customers will see</Typography>
          <Typography sx={{ mb: 1 }}>Your plan starts as soon as we confirm your payment.</Typography>
          <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', p: 1.5, bgcolor: '#fff', borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>{form.payment_instructions.trim() || "We'll contact you with payment details."}</Typography>
          {form.support_contact.trim() && <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, overflowWrap: 'anywhere' }}>Questions about billing? Contact {form.support_contact}</Typography>}
        </Box>
      </Box>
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
    <Box>
      <Banner title="Plans" actions={<Button variant="contained" sx={yellowButton} startIcon={<AddIcon />} onClick={() => setEditing(null)}>New plan</Button>}>
        What you sell. Change a plan here and it changes for everyone on it. Customers only see plans you publish.
      </Banner>
      <Box sx={{ maxWidth: PAGE }}>
      {!data.some((p) => p.is_published) && <Alert severity="warning" sx={{ mb: 2.5 }}>None of these are published. The prices are examples, so set your own before you publish.</Alert>}

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: 2.5, mb: 2.5 }}>
        {data.map((p) => (
          <Paper key={p.id} variant="outlined" sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <Box sx={{ ...steel, borderRadius: 0, px: 2.5, py: 1.75, bgcolor: p.is_published ? CRANE : '#C6D3DB', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
              <Typography variant="h5" component="h2" sx={{ fontSize: 22, overflowWrap: 'anywhere' }}>{p.name}</Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 14, fontWeight: 650, whiteSpace: 'nowrap' }}>
                {p.is_published ? <VisibilityIcon sx={{ fontSize: 18 }} /> : <VisibilityOffIcon sx={{ fontSize: 18 }} />}{p.is_published ? 'Published' : 'Not published'}
              </Box>
            </Box>
            <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', flex: 1 }}>
              <Typography color="text.secondary">{p.description}</Typography>
              <Typography variant="h4" component="p" sx={{ mt: 1.5 }}>{naira(p.price_ngn)}</Typography>
              <Typography variant="body2" color="text.secondary">a month</Typography>
              <Box component="ul" sx={{ listStyle: 'none', p: 0, my: 2, flex: 1, display: 'grid', gap: 1, alignContent: 'start' }}>
                <Box component="li" sx={{ display: 'flex', gap: 1, fontWeight: 650 }}><GroupsIcon sx={{ fontSize: 20, color: 'primary.main', mt: '2px' }} />{plural(p.seat_limit, 'seat')}</Box>
                {p.features.map((f) => <Box component="li" key={f} sx={{ display: 'flex', gap: 1 }}><CheckIcon sx={{ fontSize: 20, color: '#1B7F4B', mt: '2px' }} />{f}</Box>)}
              </Box>
              <Typography variant="body2" color="text.secondary" sx={{ py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>{p.organisations ? `${plural(p.organisations, 'organisation')} on this plan` : 'Nobody is on this plan yet'}</Typography>
              <Button variant="outlined" onClick={() => setEditing(p)}>Edit {p.name}</Button>
            </Box>
          </Paper>
        ))}
      </Box>

      <PaymentDetails onSaved={setToast} />
      </Box>
      {editing !== undefined && <PlanDialog plan={editing} onClose={() => setEditing(undefined)} onSaved={(m) => { qc.invalidateQueries({ queryKey: ['platform'] }); setEditing(undefined); setToast(m); }} />}
      <Snackbar open={!!toast} autoHideDuration={4000} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}
