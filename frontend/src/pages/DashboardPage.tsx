import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, Typography } from '@mui/material';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import type { Activity, DashboardData, DocumentType, IssueType, ShipmentListItem, Stage } from '../types';
import { DOCUMENTS, ISSUES, STAGES, STAGE_ORDER, freeDays, howLong } from '../shipments';
import { Panel, day, errorText, naira, plural } from '../components/platform/shared';

const RED = '#B42318';
const AMBER = '#8A4B00';
const row = { py: 1.25, borderTop: '1px solid', borderColor: 'divider' };
const to = (path: string) => ({ component: RouterLink, to: path });

function Reasons({ s }: { s: ShipmentListItem }) {
  const line = (key: string, color: string, text: ReactNode) => <Typography key={key} variant="body2" sx={{ color, fontWeight: 600 }}>{text}</Typography>;
  return (
    <Box>
      {s.demurrage === 'over' && s.days_left !== null && line('d', RED, `Demurrage running: ${freeDays(s.days_left)} its free days`)}
      {s.demurrage === 'soon' && s.days_left !== null && line('d', AMBER, s.days_left === 0 ? 'Today is the last free day' : `Free days run out in ${plural(s.days_left, 'day')}`)}
      {s.is_stuck && line('s', AMBER, `Stuck at ${STAGES[s.stage].label} for ${howLong(s.stage_changed_at)}`)}
      {s.open_issues.map((i) => line(i.type + i.opened_at, 'text.primary', `${ISSUES[i.type]}, ${howLong(i.opened_at)}`))}
    </Box>
  );
}

function describe(a: Activity): string {
  const c = (a.changes ?? {}) as Record<string, any>;
  const stage = (v: string) => STAGES[v as Stage]?.label ?? v;
  const money = (v: string) => naira(Number(v));
  switch (a.action) {
    case 'shipment.created': return 'added';
    case 'shipment.updated': return 'edited';
    case 'shipment.stage_changed': return `moved to ${stage(c.stage?.to)}:`;
    case 'shipment.assigned': return c.assigned_to?.to ? `assigned to ${c.assigned_to.to}:` : 'unassigned';
    case 'shipment.deleted': return `deleted ${c.title ?? 'a shipment'}`;
    case 'document.uploaded': return `uploaded a ${(DOCUMENTS[c.doc_type as DocumentType] ?? 'document').replace('Other', 'document')} for`;
    case 'document.deleted': return 'deleted a document from';
    case 'financials.updated': return 'updated the costs of';
    case 'payment.recorded': return `recorded ${money(c.amount)} paid for`;
    case 'payment.voided': return `voided a ${money(c.amount)} payment for`;
    case 'issue.opened': return `recorded "${ISSUES[c.type as IssueType]}" on`;
    case 'issue.closed': return `resolved "${ISSUES[c.type as IssueType]}" on`;
    case 'issue.reopened': return `reopened "${ISSUES[c.type as IssueType]}" on`;
    default: return 'changed';
  }
}

export default function DashboardPage() {
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const staff = user?.role === 'staff';
  const { data: d, isLoading, error } = useQuery<DashboardData>({ queryKey: ['dashboard'], queryFn: () => api.get('/dashboard').then((r) => r.data), refetchInterval: 60_000 });
  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !d) return <Alert severity="error">{errorText(error)}</Alert>;

  if (d.shipments.total === 0) {
    return (
      <Box sx={{ maxWidth: 640 }}>
        <Typography variant="h4" component="h1">{staff ? 'No jobs yet' : `Welcome, ${user?.full_name.split(' ')[0]}`}</Typography>
        <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
          {staff ? 'Jobs appear here when a manager or the owner assigns them to you. Any shipment you add yourself is yours.'
            : 'Add the first vehicle or container you are clearing. This page will then show what is stuck, which free days are running out and which papers are missing.'}
        </Typography>
        {!readOnly && <Button variant="contained" size="large" {...to('/shipments/new')}>Add shipment</Button>}
      </Box>
    );
  }

  const { shipments: n } = d;
  const biggest = Math.max(...Object.values(n.by_stage), 1);
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap', mb: 2.5 }}>
        <Box>
          <Typography variant="h4" component="h1">Dashboard</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {n.active === 0 ? 'Everything is finished. Nothing is in progress.'
              : d.attention_total === 0 ? `${plural(n.active, 'shipment')} in progress, all moving.`
              : `${d.attention_total} of ${plural(n.active, 'shipment')} in progress ${d.attention_total === 1 ? 'needs' : 'need'} attention.`}
          </Typography>
        </Box>
        {!readOnly && <Button variant="contained" {...to('/shipments/new')}>Add shipment</Button>}
      </Box>

      {!!n.unassigned && !readOnly && (
        <Alert severity="info" sx={{ mb: 2.5 }} action={<Button color="inherit" size="small" {...to('/shipments?who=0')}>Assign them</Button>}>
          {plural(n.unassigned, 'shipment')} {n.unassigned === 1 ? "isn't" : "aren't"} assigned to anyone.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1.7fr 1fr' }, columnGap: 2.5, alignItems: 'start' }}>
        <Box sx={{ minWidth: 0 }}>
          <Panel title="Needs attention" note={d.attention.length ? 'Demurrage comes first, then whatever has been stuck longest.' : undefined}>
            {d.attention.length === 0 && <Typography color="text.secondary">Nothing is stuck, no free days are running out and there are no open issues.</Typography>}
            {d.attention.map((s) => (
              <Box key={s.id} sx={{ ...row, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1.2fr' }, columnGap: 2, rowGap: 0.5 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Link {...to(`/shipments/${s.id}`)} underline="hover" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{s.title}</Link>
                  <Typography variant="body2" color="text.secondary">{s.client_name}{!staff && `, ${s.assigned_to_name ?? 'nobody assigned'}`}</Typography>
                </Box>
                <Reasons s={s} />
              </Box>
            ))}
            {(n.stuck > 0 || n.open_issues > 0) && (
              <Box sx={{ ...row, pb: 0, display: 'flex', gap: 2.5 }}>
                {n.stuck > 0 && <Link variant="body2" {...to('/shipments?show=stuck')}>All {n.stuck} stuck</Link>}
                {n.open_issues > 0 && <Link variant="body2" {...to('/shipments?show=issues')}>All with an open issue</Link>}
              </Box>
            )}
          </Panel>

          <Panel title="Missing documents">
            {d.missing_documents.length === 0 && <Typography color="text.secondary">Every shipment in progress has the papers it usually needs by now.</Typography>}
            {d.missing_documents.map((m) => (
              <Box key={m.shipment_id} sx={{ ...row, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1.2fr' }, columnGap: 2 }}>
                <Box><Link {...to(`/shipments/${m.shipment_id}?tab=documents`)} underline="hover" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{m.title}</Link>
                  <Typography variant="body2" color="text.secondary">{m.client_name}</Typography></Box>
                <Typography variant="body2">{m.missing.map((k) => DOCUMENTS[k]).join(', ')}</Typography>
              </Box>
            ))}
            {d.missing_documents_total > d.missing_documents.length && <Typography variant="body2" color="text.secondary" sx={row}>And {d.missing_documents_total - d.missing_documents.length} more.</Typography>}
          </Panel>

          <Panel title="Recent activity">
            {d.recent_activity.length === 0 && <Typography color="text.secondary">What your team does will show up here.</Typography>}
            {d.recent_activity.map((a) => (
              <Box key={a.id} sx={{ ...row, display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                  <b>{a.by ?? 'Someone'}</b> {describe(a)} {a.shipment_id && a.title && <Link {...to(`/shipments/${a.shipment_id}`)}>{a.title}</Link>}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{howLong(a.created_at)} ago</Typography>
              </Box>
            ))}
          </Panel>
        </Box>

        <Box sx={{ minWidth: 0 }}>
          <Panel title="Free days on containers">
            {d.containers.length === 0 && !d.containers_without_clock && <Typography color="text.secondary">No containers in progress have free days to count.</Typography>}
            {d.containers.map((c) => (
              <Box key={c.number + c.shipment_id} sx={{ ...row, display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Box sx={{ minWidth: 0 }}><Link {...to(`/shipments/${c.shipment_id}`)} underline="hover" sx={{ fontWeight: 600 }}>{c.number}</Link>
                  <Typography variant="body2" color="text.secondary">Last free day {day(c.last_free_day)}</Typography></Box>
                <Typography sx={{ fontWeight: 700, whiteSpace: 'nowrap', color: c.days_left < 0 ? RED : c.days_left <= 3 ? AMBER : 'text.primary' }}>{freeDays(c.days_left)}</Typography>
              </Box>
            ))}
            {d.containers_total > d.containers.length && <Typography variant="body2" color="text.secondary" sx={row}>And {d.containers_total - d.containers.length} more with longer to go.</Typography>}
            {d.containers_without_clock > 0 && <Typography variant="body2" color="text.secondary" sx={d.containers.length ? row : undefined}>{plural(d.containers_without_clock, 'container')} landed without free days entered, so there is no warning for {d.containers_without_clock === 1 ? 'it' : 'them'}.</Typography>}
          </Panel>

          <Panel title="Shipments by stage">
            {STAGE_ORDER.filter((k) => n.by_stage[k]).map((k) => (
              <Box key={k} sx={{ display: 'grid', gridTemplateColumns: '120px 1fr 32px', alignItems: 'center', gap: 1, py: 0.5 }}>
                <Link variant="body2" underline="hover" {...to(`/shipments?show=${k}`)}>{STAGES[k].label}</Link>
                <Box aria-hidden sx={{ height: 14, borderRadius: '0 4px 4px 0', bgcolor: k === 'picked_up' ? '#B9C6D3' : '#2A78D6', width: `${(n.by_stage[k]! / biggest) * 100}%`, minWidth: 4 }} />
                <Typography variant="body2" sx={{ textAlign: 'right', fontWeight: 600 }}>{n.by_stage[k]}</Typography>
              </Box>
            ))}
          </Panel>

          <Panel title={staff ? 'Money on your jobs' : 'Money'}>
            <Typography sx={{ fontSize: 26, fontWeight: 700 }}>{naira(Math.abs(d.financials.outstanding))}</Typography>
            <Typography variant="body2" color="text.secondary">{d.financials.outstanding < 0 ? 'paid by clients above what was charged' : 'still owed by clients'}</Typography>
            <Box sx={{ ...row, mt: 1.5, pb: 0.5, display: 'flex', justifyContent: 'space-between' }}><Typography variant="body2">Charged</Typography><Typography variant="body2">{naira(d.financials.total_billed)}</Typography></Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}><Typography variant="body2">Paid</Typography><Typography variant="body2">{naira(d.financials.total_paid)}</Typography></Box>
          </Panel>
        </Box>
      </Box>
    </Box>
  );
}
