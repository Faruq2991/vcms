import { useDeferredValue, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, MenuItem, Paper, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import { useAssignees } from '../components/AssigneeField';
import type { ShipmentListItem, Stage } from '../types';
import { STAGES, STAGE_ORDER } from '../shipments';
import StageLabel from '../components/StageLabel';
import { day, errorText } from '../components/platform/shared';

const PAGE = 50;

export default function ShipmentsPage() {
  const readOnly = useReadOnly();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('show') ?? '';
  const show = wanted === 'stuck' || wanted === 'issues' || STAGES[wanted as Stage] ? wanted : '';
  const staff = useAuth().user?.role === 'staff';
  const assignees = useAssignees();
  const who = params.get('who') ?? '';
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());

  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['shipments', term, show, who],
    queryFn: ({ pageParam }) => api.get<ShipmentListItem[]>('/shipments', {
      params: { search: term || undefined, ...(show === 'stuck' ? { stuck: true } : show === 'issues' ? { issues: true } : { stage: show || undefined }), assigned_to: who || undefined, skip: pageParam, limit: PAGE },
    }).then((r) => r.data),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
    placeholderData: keepPreviousData,
  });
  const rows = data?.pages.flat() ?? [];
  const set = (key: string, value: string) => setParams((p) => { if (value) p.set(key, value); else p.delete(key); return p; });
  const filtered = !!term || !!show || !!who;
  const cols = { display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: '2.2fr 1.3fr 1.7fr 1.4fr .9fr' }, columnGap: 2, rowGap: 0.75, px: 2, alignItems: 'center' };

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 3 }}>
        <Typography variant="h4" component="h1">Shipments</Typography>
        {!readOnly && <Button variant="contained" startIcon={<AddIcon />} component={RouterLink} to="/shipments/new">Add shipment</Button>}
      </Box>
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
        <TextField size="small" label="Search" placeholder="VIN, container, BL, client, make or model" value={search} onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1, maxWidth: { sm: 420 } }} inputProps={{ maxLength: 100 }} />
        <TextField size="small" select label="Show" value={show} onChange={(e) => set('show', e.target.value)} sx={{ minWidth: 190 }}
          InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
          <MenuItem value="">All shipments</MenuItem>
          <MenuItem value="stuck">Stuck, longest first</MenuItem>
          <MenuItem value="issues" divider>With an open issue</MenuItem>
          {STAGE_ORDER.map((s) => <MenuItem key={s} value={s}>{STAGES[s].label}</MenuItem>)}
        </TextField>
        {!staff && <TextField size="small" select label="Assigned to" value={assignees.data ? who : ''} onChange={(e) => set('who', e.target.value)} sx={{ minWidth: 170 }}
          InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
          <MenuItem value="">Anyone</MenuItem>
          <MenuItem value="0" divider>Nobody yet</MenuItem>
          {assignees.data?.map((a) => <MenuItem key={a.id} value={String(a.id)}>{a.full_name}</MenuItem>)}
        </TextField>}
      </Box>

      {error && <Alert severity="error">{errorText(error)}</Alert>}
      {isLoading && <Box display="flex" justifyContent="center" mt={6}><CircularProgress /></Box>}
      {data && (
        <Paper variant="outlined">
          <Box sx={{ ...cols, display: { xs: 'none', md: 'grid' }, py: 1.25, color: 'text.secondary', fontSize: 14 }}>
            <span>Shipment</span><span>Client</span><span>Port and terminal</span><span>Stage</span><span>{staff ? 'Arrival' : 'Assigned to'}</span>
          </Box>
          {rows.map((s) => (
            <Box key={s.id} sx={{ ...cols, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
              <Box sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', md: 'auto' } }}>
                <Link component={RouterLink} to={`/shipments/${s.id}`} underline="hover" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{s.title}</Link>
                <Typography variant="body2" color="text.secondary" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.contents}>{s.contents}</Typography>
              </Box>
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{s.client_name}</Typography>
              <Typography variant="body2">{s.port}
                {s.terminal && <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>{s.terminal}</Typography>}
              </Typography>
              <StageLabel shipment={s} />
              <Typography variant="body2" color="text.secondary">{staff ? (s.arrival_date ? day(s.arrival_date) : 'No date') : s.assigned_to_name ?? 'Nobody yet'}</Typography>
            </Box>
          ))}
          {!rows.length && (
            <Typography color="text.secondary" sx={{ p: 3 }}>
              {staff && !filtered ? 'No jobs are assigned to you yet. A manager or the owner hands them out, and any shipment you add is yours.' : show === 'stuck' && !term ? 'Nothing is stuck. Every shipment has moved in the last day, is finished, or is waiting for its ship.' : filtered ? 'Nothing matches. Try part of a VIN, container number or client name.' : 'No shipments yet. Add the first vehicle or container you are clearing.'}
            </Typography>
          )}
        </Paper>
      )}
      {hasNextPage && <Button sx={{ mt: 2 }} variant="outlined" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>Show more</Button>}
    </Box>
  );
}
