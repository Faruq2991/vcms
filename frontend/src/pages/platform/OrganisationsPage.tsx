import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, ButtonBase, CircularProgress, Link, Paper, TextField, Typography } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import SearchIcon from '@mui/icons-material/Search';
import { api } from '../../services/api';
import type { OrgSummary } from '../../types';
import { CRANE, NAVY } from '../../theme';
import { Banner, CustomerBox, PAGE, TINT } from '../../components/platform/look';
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
  const cols = { display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)', lg: '2.4fr 1fr 1.3fr 1.1fr 1.1fr 20px' }, columnGap: 2, rowGap: 1.25, px: { xs: 2, sm: 2.5 }, alignItems: 'center' };

  return (
    <Box>
      <Banner title="Organisations" below={(
        <Box role="group" aria-label="Show" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {Object.entries(FILTERS).map(([k, f]) => {
            const on = k === filter;
            return (
              <ButtonBase key={k} aria-pressed={on} onClick={() => setParams(k === 'all' ? {} : { show: k })}
                sx={{ px: 1.75, py: 0.75, gap: 1, borderRadius: 1, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, border: '1px solid', borderColor: on ? CRANE : 'rgba(255,255,255,.35)', bgcolor: on ? CRANE : 'transparent', color: on ? NAVY : '#fff',
                  ...(!on && { '&:hover': { bgcolor: 'rgba(255,255,255,.1)' } }), '&.Mui-focusVisible': { outline: '3px solid #fff', outlineOffset: '1px' } }}>
                {f.label} <Box component="span" sx={{ opacity: on ? 1 : 0.8, fontWeight: 700 }}>{data.filter(f.test).length}</Box>
              </ButtonBase>
            );
          })}
        </Box>
      )}>
        Every company or solo agent that has signed up. Open one to record a payment, extend a trial, change seats or suspend it.
      </Banner>

      <Box sx={{ maxWidth: PAGE }}>
        <TextField label="Search by name or owner" value={search} onChange={(e) => setSearch(e.target.value)} size="small" fullWidth
          sx={{ mb: 2, maxWidth: { sm: 400 }, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }} InputProps={{ endAdornment: <SearchIcon sx={{ color: 'text.secondary' }} /> }} />
        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <Box sx={{ ...cols, display: { xs: 'none', lg: 'grid' }, borderBottom: '1px solid', borderColor: 'divider', py: 1.25, color: 'text.secondary', fontSize: 14, bgcolor: '#F6F9FA' }}>
            <span>Organisation</span><span>Status</span><span>Plan and time left</span><span>Seats</span><span>Last active</span>
          </Box>
          {rows.map((o, i) => {
            const late = o.status === 'trial_ended' || o.status === 'overdue';
            const full = o.seats_used >= o.total_seats;
            return (
              <Box key={o.id} sx={{ ...cols, position: 'relative', py: 1.75, borderTop: i ? '1px solid' : 0, borderColor: 'divider', '&:hover': { bgcolor: '#F3F8FA' } }}>
                <Box sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', lg: 'auto' }, display: 'flex', gap: 1.5, alignItems: 'center' }}>
                  <CustomerBox name={o.name} status={o.status} />
                  <Box sx={{ minWidth: 0 }}>
                    {/* The link covers the whole row, so anywhere on it opens the account */}
                    <Link component={RouterLink} to={`/organisations/${o.id}`} underline="hover" color="text.primary" sx={{ fontWeight: 650, overflowWrap: 'anywhere', '&::after': { content: '""', position: 'absolute', inset: 0 } }}>{o.name}</Link>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{o.account_type === 'individual' ? 'Solo agent' : 'Company'}, {o.owner_email}</Typography>
                  </Box>
                </Box>
                <StatusTag status={o.status} />
                <Typography variant="body2">{o.plan_name}
                  {o.access_ends_at && <Typography component="span" variant="body2" sx={{ display: 'block', color: late ? '#8A4B00' : 'text.secondary', fontWeight: late ? 600 : 400 }}>{timeLeft(o.access_ends_at)}</Typography>}
                </Typography>
                <Box>
                  <Typography variant="body2">{o.seats_used} of {plural(o.total_seats, 'seat')}</Typography>
                  <Box aria-hidden sx={{ height: 5, borderRadius: '3px', bgcolor: TINT.grey, mt: 0.5, maxWidth: 110, overflow: 'hidden' }}>
                    <Box sx={{ height: '100%', width: `${Math.min(100, (o.seats_used / o.total_seats) * 100)}%`, bgcolor: full ? NAVY : 'primary.main' }} />
                  </Box>
                </Box>
                <Typography variant="body2" color="text.secondary">Active {ago(o.last_active_at)}</Typography>
                <ChevronRightIcon aria-hidden sx={{ color: 'text.secondary', display: { xs: 'none', lg: 'block' } }} />
              </Box>
            );
          })}
          {!rows.length && (
            <Typography color="text.secondary" sx={{ p: 3 }}>
              {data.length ? 'No organisation matches. Clear the search or choose All.' : 'Nobody has signed up yet. Share your signup page to get your first customer.'}
            </Typography>
          )}
        </Paper>
      </Box>
    </Box>
  );
}
