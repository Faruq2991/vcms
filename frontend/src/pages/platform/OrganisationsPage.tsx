import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, CircularProgress, Link, MenuItem, Paper, TextField, Typography } from '@mui/material';
import { api } from '../../services/api';
import type { OrgSummary } from '../../types';
import { STATUS, StatusTag, ago, errorText, plural, timeLeft } from '../../components/platform/shared';

const FILTERS: Record<string, { label: string; test: (o: OrgSummary) => boolean }> = {
  all: { label: 'All', test: () => true },
  active: { label: STATUS.active.label, test: (o) => o.status === 'active' },
  trial: { label: STATUS.trial.label, test: (o) => o.status === 'trial' },
  lapsed: { label: 'Trial ended or overdue', test: (o) => o.status === 'trial_ended' || o.status === 'overdue' },
  suspended: { label: STATUS.suspended.label, test: (o) => o.status === 'suspended' },
};

export default function OrganisationsPage() {
  const [params, setParams] = useSearchParams();
  const show = params.get('show') ?? 'all';
  const filter = FILTERS[show] ? show : 'all';
  const [search, setSearch] = useState('');
  const { data, isLoading, error } = useQuery<OrgSummary[]>({
    queryKey: ['platform', 'organisations'], queryFn: () => api.get('/platform/organisations').then((r) => r.data),
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;

  const q = search.trim().toLowerCase();
  const rows = data.filter(FILTERS[filter].test).filter((o) => !q || [o.name, o.owner_name, o.owner_email].some((v) => v?.toLowerCase().includes(q)));
  const cols = { display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: '2.2fr 1.1fr 1.4fr .9fr 1.1fr' }, columnGap: 2, rowGap: 1, px: 2, alignItems: 'center' };

  return (
    <Box sx={{ maxWidth: 1120 }}>
      <Typography variant="h4" component="h1">Organisations</Typography>
      <Typography color="text.secondary" sx={{ maxWidth: '72ch', mt: 0.5, mb: 3 }}>
        Every company or solo agent that has signed up. Open one to record a payment, extend a trial, change seats or suspend it.
      </Typography>
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
        <TextField size="small" label="Search by name or owner" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ flex: 1, maxWidth: { sm: 340 } }} />
        <TextField size="small" select label="Show" value={filter} onChange={(e) => setParams(e.target.value === 'all' ? {} : { show: e.target.value })} sx={{ minWidth: 210 }}>
          {Object.entries(FILTERS).map(([k, f]) => <MenuItem key={k} value={k}>{f.label} ({data.filter(f.test).length})</MenuItem>)}
        </TextField>
      </Box>

      <Paper variant="outlined">
        <Box sx={{ ...cols, display: { xs: 'none', md: 'grid' }, py: 1.25, color: 'text.secondary', fontSize: 14 }}>
          <span>Organisation</span><span>Status</span><span>Plan and time left</span><span>Seats</span><span>Last active</span>
        </Box>
        {rows.map((o) => (
          <Box key={o.id} sx={{ ...cols, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', md: 'auto' } }}>
              <Link component={RouterLink} to={`/organisations/${o.id}`} underline="hover" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{o.name}</Link>
              <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                {o.account_type === 'individual' ? 'Solo agent' : 'Company'}, {o.owner_email}
              </Typography>
            </Box>
            <StatusTag status={o.status} />
            <Typography variant="body2">{o.plan_name}
              {o.access_ends_at && <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>{timeLeft(o.access_ends_at)}</Typography>}
            </Typography>
            <Typography variant="body2">{o.seats_used} of {plural(o.total_seats, 'seat')}</Typography>
            <Typography variant="body2" color="text.secondary">Active {ago(o.last_active_at)}</Typography>
          </Box>
        ))}
        {!rows.length && (
          <Typography color="text.secondary" sx={{ p: 3 }}>
            {data.length ? 'No organisation matches. Clear the search or choose All.' : 'Nobody has signed up yet. Share your signup page to get your first customer.'}
          </Typography>
        )}
      </Paper>
    </Box>
  );
}
