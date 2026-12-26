import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, TextField, Typography,
} from '@mui/material';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import type { Financials } from '../types';
import { Badge, TINT } from './platform/look';
import { Panel, day, errorText, naira } from './platform/shared';

const COSTS = [
  { key: 'customs_duty', label: 'Customs duty' },
  { key: 'clearing_fee', label: 'Clearing fee' },
  { key: 'port_charges', label: 'Port and terminal charges' },
  { key: 'transport_fee', label: 'Transport' },
  { key: 'other_charges', label: 'Other charges' },
] as const;
type CostKey = (typeof COSTS)[number]['key'];

const METHODS: Record<string, string> = { bank_transfer: 'Bank transfer', cash: 'Cash', cheque: 'Cheque', card: 'Card or POS', other: 'Other' };
const MAX = 9_999_999_999;

/** The server sends money as text ("1500000.00") so no kobo is lost on the way. */
const num = (v: number | string) => Number(v) || 0;

function CostsDialog({ fin, url, onClose, onSaved }: { fin: Financials; url: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(() => Object.fromEntries(COSTS.map(({ key }) => [key, num(fin[key]) ? String(num(fin[key])) : ''])) as Record<CostKey, string>);
  const total = COSTS.reduce((sum, { key }) => sum + num(form[key]), 0);
  const invalid = COSTS.some(({ key }) => num(form[key]) < 0 || num(form[key]) > MAX);
  const save = useMutation({
    mutationFn: () => api.patch(url, Object.fromEntries(COSTS.map(({ key }) => [key, form[key] || '0']))),
    onSuccess: onSaved,
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Costs</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>What you're charging the client, in naira. Leave a line empty if it doesn't apply.</Typography>
        {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
        {COSTS.map(({ key, label }) => (
          <TextField key={key} fullWidth margin="dense" type="number" label={`${label} (₦)`} value={form[key]} error={num(form[key]) < 0}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })} inputProps={{ min: 0, step: '0.01' }} />
        ))}
        <Typography sx={{ mt: 1.5, fontWeight: 700 }}>Total: {naira(total)}</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={save.isPending || invalid} onClick={() => save.mutate()}>Save costs</Button>
      </DialogActions>
    </Dialog>
  );
}

function PaymentDialog({ balance, url, onClose, onSaved }: { balance: number; url: string; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const save = useMutation({
    mutationFn: () => api.post(`${url}/payments`, { amount, payment_method: method, reference: reference.trim() || null }),
    onSuccess: onSaved,
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Record a payment</DialogTitle>
      <DialogContent>
        {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
        <TextField autoFocus fullWidth margin="dense" type="number" label="Amount received (₦)" value={amount} onChange={(e) => setAmount(e.target.value)} inputProps={{ min: 0, step: '0.01' }}
          helperText={balance > 0 ? `Balance owed: ${naira(balance)}` : 'Nothing is owed at the moment'} />
        {balance > 0 && num(amount) > balance && <Alert severity="warning" sx={{ mt: 1 }}>This is more than the client owes. Check the amount before you save.</Alert>}
        <TextField select fullWidth margin="dense" label="How they paid" value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(METHODS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField fullWidth margin="dense" label="Reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} inputProps={{ maxLength: 255 }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={save.isPending || num(amount) <= 0 || num(amount) > MAX} onClick={() => save.mutate()}>Record payment</Button>
      </DialogActions>
    </Dialog>
  );
}

export default function FinancialsTab({ shipmentId }: { shipmentId: number }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const canEdit = !useReadOnly() && user?.role !== 'staff';
  const url = `/shipments/${shipmentId}/financials`;
  const [open, setOpen] = useState<'costs' | 'payment' | null>(null);
  const [voiding, setVoiding] = useState<number | null>(null);

  const { data: fin, isLoading, error } = useQuery<Financials>({ queryKey: ['financials', shipmentId], queryFn: () => api.get(url).then((r) => r.data) });
  const saved = () => {
    qc.invalidateQueries({ queryKey: ['financials', shipmentId] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    setOpen(null);
    setVoiding(null);
  };
  const voidPayment = useMutation({ mutationFn: (id: number) => api.post(`${url}/payments/${id}/void`), onSuccess: saved });

  if (isLoading) return <CircularProgress />;
  if (error || !fin) return <Alert severity="error">{errorText(error)}</Alert>;

  const total = num(fin.total_cost);
  const paid = num(fin.amount_paid);
  const balance = num(fin.balance);

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, columnGap: 2.5, alignItems: 'start' }}>
      <Panel title="Costs" badge={<Badge Icon={ReceiptLongIcon} tint={TINT.blue} />} action={canEdit && <Button size="small" variant={total ? 'outlined' : 'contained'} onClick={() => setOpen('costs')}>{total ? 'Edit costs' : 'Enter costs'}</Button>}>
        {total === 0 ? (
          <Typography color="text.secondary">No costs entered yet. Add them so the balance is right.</Typography>
        ) : (
          <>
            {COSTS.filter(({ key }) => num(fin[key]) > 0).map(({ key, label }) => (
              <Box key={key} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75 }}>
                <Typography color="text.secondary">{label}</Typography><Typography>{naira(num(fin[key]))}</Typography>
              </Box>
            ))}
            <Box sx={{ display: 'flex', justifyContent: 'space-between', pt: 1, mt: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography sx={{ fontWeight: 700 }}>Total</Typography><Typography sx={{ fontWeight: 700 }}>{naira(total)}</Typography>
            </Box>
          </>
        )}
      </Panel>

      <Panel title="Payments" badge={<Badge Icon={PaymentsIcon} tint={TINT.yellow} />} action={canEdit && <Button size="small" variant="contained" onClick={() => setOpen('payment')}>Record payment</Button>}>
        <Typography variant="h4" component="p">{balance < 0 ? naira(-balance) : naira(balance)}</Typography>
        <Typography variant="body2" color="text.secondary">
          {balance > 0 ? 'still owed by the client' : balance < 0 ? 'paid by the client above the total' : total > 0 ? 'owed. Fully paid' : 'owed'}
        </Typography>
        {total > 0 && <>
          <LinearProgress variant="determinate" value={Math.min(100, (paid / total) * 100)} sx={{ height: 8, borderRadius: 1, mt: 1.5, mb: 0.75, bgcolor: TINT.grey }} color="success" aria-label="Share paid" />
          <Typography variant="body2" color="text.secondary">{naira(paid)} of {naira(total)} paid</Typography>
        </>}
        {voidPayment.isError && <Alert severity="error" sx={{ mt: 1 }}>{errorText(voidPayment.error)}</Alert>}
        <Box sx={{ mt: 2 }}>
          {[...fin.payments].reverse().map((p) => (
            <Box key={p.id} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, ...(p.voided_at && { textDecoration: 'line-through', color: 'text.secondary' }) }}>{naira(num(p.amount))}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                  {p.voided_at ? `Voided on ${day(p.voided_at)}` : `${(p.payment_method && (METHODS[p.payment_method] ?? p.payment_method)) || 'Paid'} on ${day(p.paid_at)}${p.reference ? `, ref ${p.reference}` : ''}`}
                </Typography>
              </Box>
              {canEdit && !p.voided_at && <Button size="small" color="error" onClick={() => setVoiding(p.id)}>Void</Button>}
            </Box>
          ))}
        </Box>
      </Panel>

      {open === 'costs' && <CostsDialog fin={fin} url={url} onClose={() => setOpen(null)} onSaved={saved} />}
      {open === 'payment' && <PaymentDialog balance={balance} url={url} onClose={() => setOpen(null)} onSaved={saved} />}
      <Dialog open={voiding !== null} onClose={() => setVoiding(null)} maxWidth="xs">
        <DialogTitle>Void this payment?</DialogTitle>
        <DialogContent><Typography>Use this if it was recorded by mistake. It stops counting towards the balance but stays in the list, so there is always a record.</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setVoiding(null)}>Cancel</Button>
          <Button variant="contained" color="error" disabled={voidPayment.isPending} onClick={() => voidPayment.mutate(voiding!)}>Void payment</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
