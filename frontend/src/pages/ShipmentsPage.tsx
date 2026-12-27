import { useDeferredValue, useState } from 'react';
import { Link as RouterLink, useLocation, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, CircularProgress, Link, MenuItem, Paper, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import SearchIcon from '@mui/icons-material/Search';
import { api } from '../services/api';
import { useAuth, useReadOnly, useSolo } from '../hooks/useAuth';
import { useAssignees } from '../components/AssigneeField';
import type { DashboardData, ShipmentListItem, Stage } from '../types';
import { STAGES, STAGE_ORDER } from '../shipments';
import StageLabel from '../components/StageLabel';
import { CargoBox } from '../components/cargo';
import { Banner, Filters, PAGE as WIDTH, yellowButton } from '../components/platform/look';
import { day, errorText } from '../components/platform/shared';

const PAGE = 50;

export default function ShipmentsPage() {
  const readOnly = useReadOnly();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('show') ?? '';
  const show = wanted === 'stuck' || wanted === 'issues' || STAGES[wanted as Stage] ? wanted : '';
  const staff = useAuth().user?.role === 'staff';
  const alone = useSolo() || staff; // nobody to pick from, so the last column shows the arrival date instead
  const counts = useQuery<DashboardData>({ queryKey: ['dashboard'], queryFn: () => api.get('/dashboard').then((r) => r.data) }).data?.shipments;
  const assignees = useAssignees();
  const who = params.get('who') ?? '';
  const client = params.get('client') ?? '';
  const saved = Number(useLocation().state?.saved) || 0; // just added together
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());

  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['shipments', term, show, who, client],
    queryFn: ({ pageParam }) => api.get<ShipmentListItem[]>('/shipments', {
      params: { search: term || undefined, ...(show === 'stuck' ? { stuck: true } : show === 'issues' ? { issues: true } : { stage: show || undefined }), assigned_to: who || undefined, client: client || undefined, skip: pageParam, limit: PAGE },
    }).then((r) => r.data),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
    placeholderData: keepPreviousData,
  });
  const rows = data?.pages.flat() ?? [];
  const set = (key: string, value: string) => setParams((p) => { if (value) p.set(key, value); else p.delete(key); return p; });
  const filtered = !!term || !!show || !!who || !!client;
  const cols = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr) minmax(0, 1fr)', lg: 'minmax(0, 2.4fr) minmax(0, 1.2fr) minmax(0, 1.6fr) minmax(0, 1.5fr) minmax(0, .9fr) 20px' }, columnGap: 2, rowGap: 1, px: { xs: 2, sm: 2.5 }, alignItems: 'center' };

  return (
    <Box>
      <Banner title="Shipments" actions={!readOnly && <Button variant="contained" sx={yellowButton} startIcon={<AddIcon />} component={RouterLink} to="/shipments/new">Add shipment</Button>}
        below={<Filters value={['stuck', 'issues', 'in_transit'].includes(show) ? show : show ? '' : 'all'} onChange={(k) => set('show', k === 'all' ? '' : k)}
          options={[{ key: 'all', label: 'All', count: counts?.total }, { key: 'in_transit', label: 'In transit', count: counts && (counts.by_stage.in_transit ?? 0) }, { key: 'stuck', label: 'Stuck or late', count: counts?.stuck }, { key: 'issues', label: 'With an open issue' }]} />}>
        {staff ? 'The jobs assigned to you.' : 'Every vehicle and container you are clearing, and the ones you have finished.'}
      </Banner>
      <Box sx={{ maxWidth: WIDTH }}>
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2, flexDirection: { xs: 'column', sm: 'row' }, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}>
        <TextField size="small" label="Search" placeholder="VIN, container, BL, client, make or model" value={search} onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1, maxWidth: { sm: 420 } }} inputProps={{ maxLength: 100 }} InputProps={{ endAdornment: <SearchIcon sx={{ color: 'text.secondary' }} /> }} />
        <TextField size="small" select label="Stage" value={STAGES[show as Stage] ? show : ''} onChange={(e) => set('show', e.target.value)} sx={{ minWidth: 170 }}
          InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
          <MenuItem value="" divider>Any stage</MenuItem>
          {STAGE_ORDER.map((s) => <MenuItem key={s} value={s}>{STAGES[s].label}</MenuItem>)}
        </TextField>
        {!alone && <TextField size="small" select label="Assigned to" value={assignees.data ? who : ''} onChange={(e) => set('who', e.target.value)} sx={{ minWidth: 170 }}
          InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
          <MenuItem value="">Anyone</MenuItem>
          <MenuItem value="0" divider>Nobody yet</MenuItem>
          {assignees.data?.map((a) => <MenuItem key={a.id} value={String(a.id)}>{a.full_name}</MenuItem>)}
        </TextField>}
      </Box>

      {saved > 1 && client && <Alert severity="success" sx={{ mb: 2 }}>{saved} jobs saved for {client}. Each one now moves on its own.</Alert>}
      {client && <Chip label={`Client: ${client}`} onDelete={() => set('client', '')} sx={{ mb: 2, maxWidth: '100%', bgcolor: '#fff', border: '1px solid', borderColor: 'divider' }} />}
      {error && <Alert severity="error">{errorText(error)}</Alert>}
      {isLoading && <Box display="flex" justifyContent="center" mt={6}><CircularProgress /></Box>}
      {data && (
        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <Box sx={{ ...cols, display: { xs: 'none', lg: 'grid' }, py: 1.25, color: 'text.secondary', fontSize: 14, bgcolor: '#F6F9FA', borderBottom: '1px solid', borderColor: 'divider' }}>
            <span>Shipment</span><span>Client</span><span>Port and terminal</span><span>Stage</span><span>{alone ? 'Arrival' : 'Assigned to'}</span>
          </Box>
          {rows.map((s, i) => (
            <Box key={s.id} sx={{ ...cols, position: 'relative', py: 1.75, borderTop: i ? '1px solid' : 0, borderColor: 'divider', '&:hover': { bgcolor: '#F3F8FA' } }}>
              <Box sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', lg: 'auto' }, display: 'flex', gap: 1.5, alignItems: 'center' }}>
                <CargoBox shipment={s} />
                <Box sx={{ minWidth: 0 }}>
                  {/* The link covers the whole row, so anywhere on it opens the shipment */}
                  <Link component={RouterLink} to={`/shipments/${s.id}`} underline="hover" color="text.primary" sx={{ fontWeight: 650, overflowWrap: 'anywhere', '&::after': { content: '""', position: 'absolute', inset: 0 } }}>{s.title}</Link>
                  <Typography variant="body2" color="text.secondary" noWrap>{s.contents}</Typography>
                </Box>
              </Box>
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{s.client_name}</Typography>
              <Typography variant="body2">{s.port}
                {s.terminal && <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>{s.terminal}</Typography>}
              </Typography>
              <StageLabel shipment={s} />
              <Typography variant="body2" color="text.secondary">{alone ? (s.arrival_date ? day(s.arrival_date) : 'No date') : s.assigned_to_name ?? 'Nobody yet'}</Typography>
              <ChevronRightIcon aria-hidden sx={{ color: 'text.secondary', display: { xs: 'none', lg: 'block' } }} />
            </Box>
          ))}
          {!rows.length && (
            <Typography color="text.secondary" sx={{ p: 3 }}>
              {staff && !filtered ? 'No jobs are assigned to you yet. A manager or the owner hands them out, and any shipment you add is yours.' : show === 'stuck' && !term ? 'Nothing is stuck. Every shipment has moved in the last day, is finished, or is on its way and on time.' : filtered ? 'Nothing matches. Try part of a VIN, container number or client name.' : 'No shipments yet. Add the first vehicle or container you are clearing.'}
            </Typography>
          )}
        </Paper>
      )}
      {hasNextPage && <Button sx={{ mt: 2 }} variant="outlined" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>Show more</Button>}
      </Box>
    </Box>
  );
}
