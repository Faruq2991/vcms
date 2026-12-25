import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, MenuItem, Tab, Tabs, TextField, Typography } from '@mui/material';
import { api } from '../services/api';
import { useReadOnly } from '../hooks/useAuth';
import type { Shipment, ShipmentStatus, Vehicle } from '../types';
import { SHIPMENT_STATUS, STATUS_ORDER } from '../shipments';
import StatusLabel from '../components/StatusLabel';
import FinancialsTab from '../components/FinancialsTab';
import DocumentsTab from '../components/DocumentsTab';
import { Panel, day, errorText } from '../components/platform/shared';

function Info({ rows }: { rows: Array<[string, string | null | undefined]> }) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 1, columnGap: 2, '& dt': { color: 'text.secondary' }, '& dd': { m: 0, overflowWrap: 'anywhere' } }}>
      {rows.map(([label, value]) => <Box key={label} sx={{ display: 'contents' }}><dt>{label}</dt><dd>{value || 'Not given'}</dd></Box>)}
    </Box>
  );
}

function Car({ v }: { v: Vehicle }) {
  return (
    <Box sx={{ py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
      <Typography sx={{ fontWeight: 600 }}>{v.year} {v.make} {v.model}{v.color && `, ${v.color}`}</Typography>
      <Typography variant="body2" color="text.secondary">VIN {v.vin}</Typography>
    </Box>
  );
}

export default function ShipmentDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const readOnly = useReadOnly();
  const [tab, setTab] = useState(0);
  const { data: s, isLoading, error } = useQuery<Shipment>({ queryKey: ['shipment', id], queryFn: () => api.get(`/shipments/${id}`).then((r) => r.data) });
  const setStatus = useMutation({
    mutationFn: (status: ShipmentStatus) => api.patch<Shipment>(`/shipments/${id}`, { status }),
    onSuccess: (r) => {
      qc.setQueryData(['shipment', id], r.data);
      qc.invalidateQueries({ queryKey: ['shipments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !s) return <Alert severity="error">{errorText(error)}</Alert>;

  return (
    <Box sx={{ maxWidth: 1120 }}>
      <Link component={RouterLink} to="/shipments" variant="body2">All shipments</Link>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap', mt: 0.5 }}>
        <Box>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere' }}>{s.title}</Typography>
          <Typography color="text.secondary">For {s.client_name}</Typography>
        </Box>
        {readOnly ? <StatusLabel status={s.status} /> : (
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
            <TextField select size="small" label="Status" value={s.status} disabled={setStatus.isPending} onChange={(e) => setStatus.mutate(e.target.value as ShipmentStatus)} sx={{ minWidth: 180 }}>
              {STATUS_ORDER.map((k) => <MenuItem key={k} value={k}>{SHIPMENT_STATUS[k].label}</MenuItem>)}
            </TextField>
            <Button variant="outlined" component={RouterLink} to={`/shipments/${s.id}/edit`}>Edit details</Button>
          </Box>
        )}
      </Box>
      {setStatus.isError && <Alert severity="error" sx={{ mt: 2 }}>{errorText(setStatus.error)}</Alert>}

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ my: 2.5 }}>
        <Tab label="Details" /><Tab label="Documents" /><Tab label="Costs and payments" />
      </Tabs>

      {tab === 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 2.5, alignItems: 'start' }}>
          <Box sx={{ minWidth: 0 }}>
            {s.vehicles.length > 0 && <Panel title={s.vehicles.length === 1 ? 'Vehicle' : 'Vehicles'}>{s.vehicles.map((v) => <Car key={v.vin} v={v} />)}</Panel>}
            {s.containers.map((c) => (
              <Panel key={c.number} title={`Container ${c.number}`} note={c.size ?? undefined}>
                {c.vehicles.map((v) => <Car key={v.vin} v={v} />)}
                {c.cargo_description && <Box sx={{ py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Typography sx={{ fontWeight: 600 }}>{c.vehicles.length ? 'Other cargo' : 'Cargo'}</Typography>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{c.cargo_description}</Typography>
                </Box>}
              </Panel>
            ))}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Panel title="Arrival">
              <Info rows={[['Port', s.port], ['Terminal', s.terminal], ['Bill of lading', s.bl_number],
                ['Arrival date', s.arrival_date && day(s.arrival_date)], ['Expected delivery', s.expected_delivery && day(s.expected_delivery)]]} />
            </Panel>
            <Panel title="Client"><Info rows={[['Name', s.client_name], ['Phone', s.client_phone], ['Email', s.client_email]]} /></Panel>
            {s.notes && <Panel title="Notes"><Typography sx={{ whiteSpace: 'pre-wrap' }}>{s.notes}</Typography></Panel>}
          </Box>
        </Box>
      )}
      {tab === 1 && <DocumentsTab shipmentId={s.id} />}
      {tab === 2 && <FinancialsTab shipmentId={s.id} />}
    </Box>
  );
}
