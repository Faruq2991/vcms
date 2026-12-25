import { useState } from 'react';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, Tab, Tabs, Typography } from '@mui/material';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import AssigneeField from '../components/AssigneeField';
import type { Shipment, Vehicle } from '../types';
import { STAGES, freeDays, howLong } from '../shipments';
import StageProgress from '../components/StageProgress';
import FinancialsTab from '../components/FinancialsTab';
import IssuesTab from '../components/IssuesTab';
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
  const readOnly = useReadOnly();
  const staff = useAuth().user?.role === 'staff';
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'documents' ? 2 : 0);
  const { data: s, isLoading, error } = useQuery<Shipment>({ queryKey: ['shipment', id], queryFn: () => api.get(`/shipments/${id}`).then((r) => r.data) });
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
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          {!staff && !readOnly ? <AssigneeField shipment={s} /> : !staff && <Typography variant="body2" color="text.secondary">Assigned to {s.assigned_to_name ?? 'nobody yet'}</Typography>}
          {!readOnly && <Button variant="outlined" component={RouterLink} to={`/shipments/${s.id}/edit`}>Edit details</Button>}
        </Box>
      </Box>
      <StageProgress shipment={s} />

      <Tabs value={tab} variant="scrollable" allowScrollButtonsMobile onChange={(_, v) => setTab(v)} sx={{ mb: 2.5 }}>
        <Tab label="Details" /><Tab label={s.open_issues.length ? `Issues (${s.open_issues.length})` : 'Issues'} /><Tab label={s.missing_documents.length ? `Documents (${s.missing_documents.length} missing)` : 'Documents'} /><Tab label="Costs and payments" /><Tab label="History" />
      </Tabs>

      {tab === 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 2.5, alignItems: 'start' }}>
          <Box sx={{ minWidth: 0 }}>
            {s.vehicles.length > 0 && <Panel title={s.vehicles.length === 1 ? 'Vehicle' : 'Vehicles'}>{s.vehicles.map((v) => <Car key={v.vin} v={v} />)}</Panel>}
            {s.containers.map((c) => (
              <Panel key={c.number} title={`Container ${c.number}`} note={c.size ?? undefined}>
                {c.last_free_day && c.days_left != null ? (
                  <Typography sx={{ pb: 1.25, fontWeight: 600, color: c.days_left < 0 ? '#B42318' : c.days_left <= 3 ? '#8A4B00' : 'text.primary' }}>
                    {s.stage === 'picked_up' ? (c.days_left < 0 ? `Picked up ${freeDays(c.days_left)}` : 'Picked up within its free days') : `Free days: ${freeDays(c.days_left).toLowerCase()}`}
                    <Typography component="span" variant="body2" color="text.secondary" sx={{ display: 'block' }}>Last free day {day(c.last_free_day)}</Typography>
                  </Typography>
                ) : s.stage !== 'picked_up' && <Typography variant="body2" color="text.secondary" sx={{ pb: 1.25 }}>Free days not entered, so there's no demurrage warning. Add them under Edit details.</Typography>}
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
              <Info rows={[['Port', s.port], ['Terminal', s.terminal], ['Bill of lading', s.bl_number], ...(s.containers.length ? [['PAAR number', s.paar_number] as [string, string | null | undefined]] : []),
                ['Arrival date', s.arrival_date && day(s.arrival_date)], ['Expected delivery', s.expected_delivery && day(s.expected_delivery)]]} />
            </Panel>
            <Panel title="Client"><Info rows={[['Name', s.client_name], ['Phone', s.client_phone], ['Email', s.client_email]]} /></Panel>
            {s.notes && <Panel title="Notes"><Typography sx={{ whiteSpace: 'pre-wrap' }}>{s.notes}</Typography></Panel>}
          </Box>
        </Box>
      )}
      {tab === 1 && <IssuesTab shipment={s} />}
      {tab === 2 && <DocumentsTab shipment={s} />}
      {tab === 3 && <FinancialsTab shipmentId={s.id} />}
      {tab === 4 && (
        <Panel title="Stage history" note="Every move is recorded and can't be edited.">
          {s.history.map((h, i) => {
            const until = i === 0 ? (s.stage === 'picked_up' ? null : Date.now()) : s.history[i - 1].changed_at;
            return (
              <Box key={h.changed_at + h.to_stage} sx={{ py: 1.25, borderTop: '1px solid', borderColor: 'divider' }}>
                <Typography sx={{ fontWeight: 600 }}>{STAGES[h.to_stage].label}{until && <Typography component="span" color="text.secondary"> for {howLong(h.changed_at, until)}{i === 0 && ' so far'}</Typography>}</Typography>
                {h.reason && <Typography variant="body2">{h.reason}</Typography>}
                <Typography variant="body2" color="text.secondary">
                  {new Date(h.changed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{h.by && ` by ${h.by}`}{h.from_stage && `, from ${STAGES[h.from_stage].label}`}
                </Typography>
              </Box>
            );
          })}
        </Panel>
      )}
    </Box>
  );
}
