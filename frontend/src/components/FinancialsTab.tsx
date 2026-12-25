import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  Grid,
  LinearProgress,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import { errorText } from './platform/shared';
import type { Financials } from '../types';

function fmt(amount: number, currency = 'NGN') {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
}

function CostRow({ label, value, currency }: { label: string; value: number; currency: string }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2">{fmt(value, currency)}</Typography>
    </Box>
  );
}

export default function FinancialsTab({ vehicleId }: { vehicleId: number }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const canEditMoney = !readOnly && (user?.role === 'owner' || user?.role === 'manager');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentRef, setPaymentRef] = useState('');

  const { data: fin, isLoading } = useQuery<Financials>({
    queryKey: ['financials', vehicleId],
    queryFn: () => api.get(`/vehicles/${vehicleId}/financials`).then((r) => r.data),
  });

  const payMutation = useMutation({
    mutationFn: (data: { amount: number; payment_method: string; reference: string }) =>
      api.post(`/vehicles/${vehicleId}/financials/payments`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['financials', vehicleId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setPaymentAmount('');
      setPaymentRef('');
    },
  });

  if (isLoading) return <CircularProgress />;
  if (!fin) return <Alert severity="error">Could not load financials</Alert>;

  const paidPct = fin.total_cost > 0 ? Math.min((fin.amount_paid / fin.total_cost) * 100, 100) : 0;

  return (
    <Grid container spacing={2}>
      {/* Costs breakdown */}
      <Grid item xs={12} md={6}>
        <Card>
          <CardContent>
            <Typography variant="subtitle1" fontWeight={600} mb={2}>Cost Breakdown</Typography>
            <CostRow label="Customs Duty" value={fin.customs_duty} currency={fin.currency} />
            <CostRow label="Clearing Fee" value={fin.clearing_fee} currency={fin.currency} />
            <CostRow label="Port Charges" value={fin.port_charges} currency={fin.currency} />
            <CostRow label="Transport Fee" value={fin.transport_fee} currency={fin.currency} />
            <CostRow label="Other Charges" value={fin.other_charges} currency={fin.currency} />
            <Divider sx={{ my: 1 }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body1" fontWeight={700}>Total</Typography>
              <Typography variant="body1" fontWeight={700}>{fmt(fin.total_cost, fin.currency)}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
              <Typography variant="body2" color="success.main">Paid</Typography>
              <Typography variant="body2" color="success.main">{fmt(fin.amount_paid, fin.currency)}</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
              <Typography variant="body2" color={fin.balance > 0 ? 'warning.main' : 'success.main'} fontWeight={600}>
                Balance
              </Typography>
              <Typography variant="body2" color={fin.balance > 0 ? 'warning.main' : 'success.main'} fontWeight={600}>
                {fmt(fin.balance, fin.currency)}
              </Typography>
            </Box>
            <LinearProgress variant="determinate" value={paidPct} sx={{ mt: 2, height: 8, borderRadius: 4 }} />
            <Typography variant="caption" color="text.secondary">{paidPct.toFixed(0)}% paid</Typography>
          </CardContent>
        </Card>
      </Grid>

      {/* Record payment */}
      <Grid item xs={12} md={6}>
        {canEditMoney && (<Card>
          <CardContent>
            <Typography variant="subtitle1" fontWeight={600} mb={2}>Record Payment</Typography>
            {payMutation.isError && (
              <Alert severity="error" sx={{ mb: 1 }}>{errorText(payMutation.error)}</Alert>
            )}
            <TextField
              label="Amount"
              type="number"
              fullWidth
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
              sx={{ mb: 1 }}
              inputProps={{ min: 0 }}
            />
            <TextField
              label="Payment Method"
              fullWidth
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              placeholder="bank_transfer, cash, cheque..."
              sx={{ mb: 1 }}
            />
            <TextField
              label="Reference"
              fullWidth
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              sx={{ mb: 2 }}
            />
            <Button
              variant="contained"
              fullWidth
              disabled={!paymentAmount || payMutation.isPending}
              onClick={() => payMutation.mutate({
                amount: parseFloat(paymentAmount),
                payment_method: paymentMethod,
                reference: paymentRef,
              })}
            >
              {payMutation.isPending ? 'Recording...' : 'Record Payment'}
            </Button>
          </CardContent>
        </Card>)}

        {/* Payment history */}
        {fin.payments.length > 0 && (
          <Card sx={{ mt: 2 }}>
            <CardContent>
              <Typography variant="subtitle2" mb={1}>Payment History</Typography>
              {fin.payments.map((p) => (
                <Box key={p.id} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
                  <Box>
                    <Typography variant="body2">{fmt(p.amount, p.currency)}</Typography>
                    {p.reference && (
                      <Typography variant="caption" color="text.secondary">{p.reference}</Typography>
                    )}
                  </Box>
                  <Typography variant="caption" color="text.secondary">
                    {new Date(p.paid_at).toLocaleDateString()}
                  </Typography>
                </Box>
              ))}
            </CardContent>
          </Card>
        )}
      </Grid>
    </Grid>
  );
}
