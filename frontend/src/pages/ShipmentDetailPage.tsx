import { useState } from 'react';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, Paper, Tab, Tabs, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DescriptionIcon from '@mui/icons-material/Description';
import EventIcon from '@mui/icons-material/Event';
import HistoryIcon from '@mui/icons-material/History';
import InfoIcon from '@mui/icons-material/InfoOutlined';
import NotesIcon from '@mui/icons-material/Notes';
import PaymentsIcon from '@mui/icons-material/Payments';
import PersonIcon from '@mui/icons-material/Person';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import { api } from '../services/api';
import { useAuth, useReadOnly, useSolo } from '../hooks/useAuth';
import AssigneeField from '../components/AssigneeField';
import type { Shipment, ShipmentListItem, Vehicle } from '../types';
import { PAAR, STAGES, due, freeDays, howLong, isPaarMove, moveLabel } from '../shipments';
import StageLabel from '../components/StageLabel';
import StageProgress from '../components/StageProgress';
import FinancialsTab from '../components/FinancialsTab';
import IssuesTab from '../components/IssuesTab';
import DocumentsTab from '../components/DocumentsTab';
import { CONDITIONS, CarIcon, CargoBox, ContainerIcon, conditionOf } from '../components/cargo';
import { Badge, Banner, Figure, Hanging, PAGE, TINT, clearButton } from '../components/platform/look';
import { Panel, day, errorText } from '../components/platform/shared';

function Info({ rows }: { rows: Array<[string, string | null | undefined]> }) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '110px minmax(0, 1fr)', sm: '150px minmax(0, 1fr)' }, rowGap: 1, columnGap: 2, '& dt': { color: 'text.secondary' }, '& dd': { m: 0, overflowWrap: 'anywhere' } }}>
      {rows.map(([label, value]) => <Box key={label} sx={{ display: 'contents' }}><dt>{label}</dt><dd>{value || 'Not given'}</dd></Box>)}
    </Box>
  );
}

const MORE = 5;

/** A client often has several jobs at once, for example a RoRo car and a container from the same trip. */
function OtherJobs({ s }: { s: Shipment }) {
  const { data } = useQuery<ShipmentListItem[]>({ queryKey: ['shipments', 'client', s.client_name], queryFn: () => api.get('/shipments', { params: { client: s.client_name, limit: MORE + 2 } }).then((r) => r.data) });
  const others = data?.filter((o) => o.id !== s.id) ?? [];
  if (!others.length) return null;
  return (
    <Panel title={`Other jobs for ${s.client_name}`}>
      {others.slice(0, MORE).map((o) => (
        <Box key={o.id} sx={{ py: 1.25, borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <CargoBox shipment={o} />
          <Box sx={{ minWidth: 0 }}>
            <Link component={RouterLink} to={`/shipments/${o.id}`} sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{o.title}</Link>
            <StageLabel shipment={o} />
          </Box>
        </Box>
      ))}
      {others.length > MORE && <Button size="small" component={RouterLink} to={`/shipments?client=${encodeURIComponent(s.client_name)}`} sx={{ mt: 1 }}>See all</Button>}
    </Panel>
  );
}

function Car({ v }: { v: Vehicle }) {
  return (
    <Box sx={{ py: 1.25, borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1.5, alignItems: 'center' }}>
      <Badge Icon={CarIcon} tint={TINT.blue} />
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 650 }}>{v.year} {v.make} {v.model}{v.color && `, ${v.color}`}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>VIN {v.vin}</Typography>
      </Box>
    </Box>
  );
}

/** The one thing to know first: free days if a container has them, otherwise the stage. */
function Standing({ s }: { s: Shipment }) {
  const { paint, Icon, label } = CONDITIONS[conditionOf(s)];
  const clock = s.containers.filter((c) => c.last_free_day && c.days_left != null).sort((a, b) => a.days_left! - b.days_left!)[0];
  if (s.stage === 'picked_up') return <Hanging paint={paint} Icon={Icon} label="Finished" big="Picked up" small={`on ${day(s.stage_changed_at)}`} />;
  if (s.stage === 'in_transit' && s.demurrage !== 'over') return <Hanging paint={paint} Icon={Icon} label={label} big={s.arrival_date ? due(s.arrival_date) : 'In transit'} small={s.arrival_date ? `Expected ${day(s.arrival_date)}` : 'No arrival date yet'} />;
  if (clock) return <Hanging paint={paint} Icon={Icon} label={label} big={freeDays(clock.days_left!)} small={clock.days_left === 0 ? 'Demurrage starts tomorrow' : `Last free day ${day(clock.last_free_day!)}`} />;
  return <Hanging paint={paint} Icon={Icon} label={label} big={STAGES[s.stage].label} small={`for ${howLong(s.stage_changed_at)}`} />;
}

/** A fresh page for each job, so an open tab or a half-typed box never carries over to the next one. */
export default function ShipmentDetailPage() {
  const { id = '' } = useParams();
  return <ShipmentDetail key={id} id={id} />;
}

function ShipmentDetail({ id }: { id: string }) {
  const readOnly = useReadOnly();
  const staff = useAuth().user?.role === 'staff';
  const solo = useSolo();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'documents' ? 2 : 0);
  const { data: s, isLoading, error } = useQuery<Shipment>({ queryKey: ['shipment', id], queryFn: () => api.get(`/shipments/${id}`).then((r) => r.data) });
  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !s) return <Alert severity="error">{errorText(error)}</Alert>;

  return (
    <Box>
      <Banner title={s.title} aside={<Standing s={s} />}
        above={<Link component={RouterLink} to="/shipments" variant="body2" sx={{ color: '#C9D8E4', textDecorationColor: 'rgba(255,255,255,.4)', display: 'inline-flex', alignItems: 'center', gap: 0.5 }}><ArrowBackIcon sx={{ fontSize: 16 }} />All shipments</Link>}
        actions={!readOnly && <Button variant="outlined" sx={clearButton} component={RouterLink} to={`/shipments/${s.id}/edit`}>Edit details</Button>}>
        For {s.client_name}. {s.port}{s.terminal && `, ${s.terminal}`}.
      </Banner>

      <Box sx={{ maxWidth: PAGE }}>
      <StageProgress shipment={s} />

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(auto-fit, minmax(0, 1fr))' }, gridAutoFlow: { lg: 'column' }, gridAutoColumns: { lg: 'minmax(0, 1fr)' }, gap: { xs: 1.5, sm: 2.5 }, mb: 2.5 }}>
        <Figure Icon={DescriptionIcon} tint={s.missing_documents.length ? TINT.amber : TINT.green} onClick={() => setTab(2)}
          value={s.missing_documents.length ? `${s.missing_documents.length} missing` : 'All in'} label={s.missing_documents.length ? 'papers usually needed by now' : 'the papers needed by now'} />
        <Figure Icon={ReportProblemIcon} tint={s.open_issues.length ? TINT.amber : TINT.green} onClick={() => setTab(1)}
          value={s.open_issues.length || 'None'} label={s.open_issues.length === 1 ? 'open issue' : 'open issues'} />
        <Figure Icon={EventIcon} tint={TINT.blue} value={s.arrival_date ? day(s.arrival_date) : 'No date'} label={s.stage === 'in_transit' ? 'expected arrival' : 'arrived'} />
        {!staff && !solo && (
          <Paper variant="outlined" sx={{ p: 2, display: 'flex', gap: 1.5, alignItems: 'center' }}>
            <Badge Icon={PersonIcon} tint={TINT.blue} />
            {readOnly ? <Typography variant="body2" color="text.secondary">Assigned to {s.assigned_to_name ?? 'nobody yet'}</Typography> : <AssigneeField shipment={s} />}
          </Paper>
        )}
      </Box>

      <Tabs value={tab} variant="scrollable" allowScrollButtonsMobile onChange={(_, v) => setTab(v)} sx={{ mb: 2.5, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', fontSize: 15, fontWeight: 600, minHeight: 48 } }}>
        <Tab icon={<InfoIcon />} iconPosition="start" label="Details" /><Tab icon={<ReportProblemIcon />} iconPosition="start" label={s.open_issues.length ? `Issues (${s.open_issues.length})` : 'Issues'} /><Tab icon={<DescriptionIcon />} iconPosition="start" label={s.missing_documents.length ? `Documents (${s.missing_documents.length} missing)` : 'Documents'} /><Tab icon={<PaymentsIcon />} iconPosition="start" label="Costs and payments" /><Tab icon={<HistoryIcon />} iconPosition="start" label="History" />
      </Tabs>

      {tab === 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, columnGap: 2.5, alignItems: 'start' }}>
          <Box sx={{ minWidth: 0 }}>
            {s.vehicles.length > 0 && <Panel title={s.vehicles.length === 1 ? 'Vehicle' : 'Vehicles'}>{s.vehicles.map((v) => <Car key={v.vin} v={v} />)}</Panel>}
            {s.containers.map((c) => (
              <Panel key={c.number} title={`Container ${c.number}`} note={c.size ?? undefined} badge={<Badge Icon={ContainerIcon} tint={TINT.yellow} />}>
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
            <Panel title="Arrival" badge={<Badge Icon={EventIcon} tint={TINT.blue} />}>
              <Info rows={[['Port', s.port], ['Terminal', s.terminal], ['Bill of lading', s.bl_number], ...(s.containers.length ? [['PAAR', s.paar_status && PAAR[s.paar_status].replace('PAAR ', '').replace(/^./, (c) => c.toUpperCase())], ['PAAR number', s.paar_number]] as Array<[string, string | null | undefined]> : []),
                [s.stage === 'in_transit' ? 'Expected arrival' : 'Arrived on', s.arrival_date && day(s.arrival_date)], ['Expected delivery', s.expected_delivery && day(s.expected_delivery)]]} />
            </Panel>
            <Panel title="Client" badge={<Badge Icon={PersonIcon} tint={TINT.blue} />}><Info rows={[['Name', s.client_name], ['Phone', s.client_phone], ['Email', s.client_email]]} /></Panel>
            <OtherJobs s={s} />
            {s.notes && <Panel title="Notes" badge={<Badge Icon={NotesIcon} tint={TINT.grey} />}><Typography sx={{ whiteSpace: 'pre-wrap' }}>{s.notes}</Typography></Panel>}
          </Box>
        </Box>
      )}
      {tab === 1 && <IssuesTab shipment={s} />}
      {tab === 2 && <DocumentsTab shipment={s} />}
      {tab === 3 && <FinancialsTab shipmentId={s.id} />}
      {tab === 4 && (
        <Panel title="History" note="Every move is recorded and can't be edited.">
          {s.history.map((h, i) => {
            // How long it stayed there: until the next move on the same track. An approved PAAR and a pickup are the end of theirs.
            const paar = isPaarMove(h.to_stage);
            const later = s.history.slice(0, i).reverse().find((x) => isPaarMove(x.to_stage) === paar);
            const over = h.to_stage === 'picked_up' || h.to_stage === 'paar_approved' || h.to_stage === 'paar_not_applied' || (paar && s.stage === 'picked_up');
            const until = later ? later.changed_at : over ? null : Date.now();
            return (
              <Box key={h.changed_at + h.to_stage} sx={{ position: 'relative', pl: 3.5, pb: 2,
                '&::before': { content: '""', position: 'absolute', left: 6, top: 8, bottom: i === s.history.length - 1 ? 'auto' : -8, width: 2, bgcolor: 'divider' },
                '&::after': { content: '""', position: 'absolute', left: 0, top: 6, width: 14, height: 14, borderRadius: isPaarMove(h.to_stage) ? '50%' : '3px', bgcolor: i ? '#9DB4CC' : 'primary.main' } }}>
                <Typography sx={{ fontWeight: 650 }}>{moveLabel(h.to_stage)}{until && <Typography component="span" color="text.secondary"> for {howLong(h.changed_at, until)}{!later && ' so far'}</Typography>}</Typography>
                {h.reason && <Typography variant="body2">{h.reason}</Typography>}
                <Typography variant="body2" color="text.secondary">
                  {new Date(h.changed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{h.by && ` by ${h.by}`}{h.from_stage && `, from ${moveLabel(h.from_stage)}`}
                </Typography>
              </Box>
            );
          })}
        </Panel>
      )}
      </Box>
    </Box>
  );
}
