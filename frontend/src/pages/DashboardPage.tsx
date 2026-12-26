import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Link, Typography } from '@mui/material';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import AddIcon from '@mui/icons-material/Add';
import DescriptionIcon from '@mui/icons-material/Description';
import DirectionsBoatIcon from '@mui/icons-material/DirectionsBoat';
import PaymentsIcon from '@mui/icons-material/Payments';
import PersonAddIcon from '@mui/icons-material/PersonAddAlt1';
import { api } from '../services/api';
import { useAuth, useReadOnly, useSolo } from '../hooks/useAuth';
import type { Activity, DashboardData, DocumentType, IssueType, PaarStatus, ShipmentListItem, Stage } from '../types';
import { DOCUMENTS, ISSUES, PAAR, STAGES, STAGE_ORDER, due, freeDays, howLong } from '../shipments';
import { CONDITIONS, CONDITION_ORDER, CargoBox, ContainerIcon, conditionOf } from '../components/cargo';
import { Badge, Banner, Figure, PAGE, TINT, clearButton, greeting, steel, yellowButton } from '../components/platform/look';
import { Panel, day, errorText, naira, plural } from '../components/platform/shared';
import { SLOTS, Stack } from '../components/platform/Yard';

const RED = '#B42318';
const AMBER = '#8A4B00';
const row = { py: 1.25, borderTop: '1px solid', borderColor: 'divider' };
const to = (path: string) => ({ component: RouterLink, to: path });
const wholeRow = { '&::after': { content: '""', position: 'absolute', inset: 0 } }; // anywhere on the row opens it

/** One lane per stage, one container per shipment in it. */
function StageLanes({ counts }: { counts: DashboardData['shipments']['by_stage'] }) {
  const FIT = 6;
  return (
    <>
      {STAGE_ORDER.filter((k) => counts[k]).map((k) => {
        const n = counts[k]!;
        const paint = CONDITIONS[k === 'picked_up' ? 'finished' : k === 'released' ? 'released' : k === 'in_transit' ? 'sea' : 'moving'].paint;
        return (
          <Box key={k} sx={{ position: 'relative', display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr) 28px', alignItems: 'center', gap: 1, py: 0.75, '&:hover': { bgcolor: '#F3F8FA' } }}>
            <Link variant="body2" underline="hover" color="text.primary" sx={wholeRow} {...to(`/shipments?show=${k}`)}>{STAGES[k].label}</Link>
            <Box aria-hidden sx={{ display: 'flex', gap: '3px', borderBottom: '2px solid', borderColor: 'divider', pb: '2px' }}>
              {Array.from({ length: Math.min(n, FIT) }, (_, i) => <Box key={i} sx={{ ...steel, borderRadius: '2px', height: 16, flex: '0 1 26px', bgcolor: paint }} />)}
              {n > FIT && <Typography component="span" sx={{ fontSize: 14, lineHeight: '16px', color: 'text.secondary' }}>+</Typography>}
            </Box>
            <Typography variant="body2" sx={{ textAlign: 'right', fontWeight: 650 }}>{n}</Typography>
          </Box>
        );
      })}
    </>
  );
}

function Reasons({ s }: { s: ShipmentListItem }) {
  const line = (key: string, color: string, text: ReactNode) => <Typography key={key} variant="body2" sx={{ color, fontWeight: 600 }}>{text}</Typography>;
  return (
    <Box>
      {s.demurrage === 'over' && s.days_left !== null && line('d', RED, `Demurrage running: ${freeDays(s.days_left)} its free days`)}
      {s.demurrage === 'soon' && s.days_left !== null && line('d', AMBER, s.days_left === 0 ? 'Today is the last free day' : `Free days run out in ${plural(s.days_left, 'day')}`)}
      {s.stuck_on.includes('late') && line('l', AMBER, `Still in transit, ${due(s.arrival_date)}`)}
      {s.stuck_on.includes('stage') && line('s', AMBER, `Stuck at ${STAGES[s.stage].label} for ${howLong(s.stage_changed_at)}`)}
      {s.stuck_on.includes('paar') && s.paar_changed_at && line('p', AMBER, `Waiting for PAAR approval for ${howLong(s.paar_changed_at)}`)}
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
    case 'shipment.paar_changed': return `marked ${PAAR[c.paar_status?.to as PaarStatus] ?? 'the PAAR'} on`;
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

/** Jobs in progress as containers in the yard, painted by how they are doing. */
function Jobs({ urgent, active }: { urgent: ShipmentListItem[]; active: number }) {
  const list = useQuery({ queryKey: ['shipments', 'yard'], queryFn: () => api.get<ShipmentListItem[]>('/shipments', { params: { limit: 50 } }).then((r) => r.data), refetchInterval: 60_000 });
  const known = new Set(urgent.map((s) => s.id));
  const all = [...urgent, ...(list.data ?? []).filter((s) => s.stage !== 'picked_up' && !known.has(s.id))];
  const rank = (s: ShipmentListItem) => CONDITION_ORDER.indexOf(conditionOf(s));
  const shown = all.sort((a, b) => rank(a) - rank(b)).slice(0, active > SLOTS ? SLOTS - 1 : SLOTS)
    .reverse() // the ones to act on sit on top
    .map((s) => ({ key: s.id, name: s.title.replace(/^Container /, ''), to: `/shipments/${s.id}`, rank: rank(s), ...CONDITIONS[conditionOf(s)] }));
  return <Stack shown={shown} more={Math.max(0, active - shown.length)} moreTo="/shipments" empty={active ? '' : 'Each shipment you add becomes a container here.'} />;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const solo = useSolo();
  const staff = user?.role === 'staff';
  const { data: d, isLoading, error } = useQuery<DashboardData>({ queryKey: ['dashboard'], queryFn: () => api.get('/dashboard').then((r) => r.data), refetchInterval: 60_000 });
  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !d) return <Alert severity="error">{errorText(error)}</Alert>;

  const firstName = user?.full_name.split(' ')[0];
  const addButton = !readOnly && <Button variant="contained" startIcon={<AddIcon />} sx={yellowButton} {...to('/shipments/new')}>Add shipment</Button>;

  if (d.shipments.total === 0) {
    return (
      <Banner title={staff ? 'No jobs yet' : `Welcome, ${firstName}`} asideFrom="lg" aside={<Jobs urgent={[]} active={0} />} actions={addButton}>
        {staff ? 'Jobs appear here when a manager or the owner assigns them to you. Any shipment you add yourself is yours.'
          : 'Add the first vehicle or container you are clearing. This page will then show what is stuck, which free days are running out and which papers are missing.'}
      </Banner>
    );
  }

  const { shipments: n, attention_total: need } = d;
  const owed = d.financials.outstanding;
  const share = d.financials.total_billed > 0 ? Math.min(1, d.financials.total_paid / d.financials.total_billed) : 0;
  return (
    <Box>
      <Banner title={`${greeting()}, ${firstName}. ${n.active === 0 ? 'Everything is finished.' : need === 0 ? 'Everything is moving.' : `${plural(need, 'shipment').replace(' ', '\u00a0')} ${need === 1 ? 'needs' : 'need'} attention.`}`}
        asideFrom="lg" aside={<Jobs urgent={d.attention} active={n.active} />}
        actions={<Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>{addButton}<Button variant="outlined" sx={clearButton} {...to('/shipments')}>All shipments</Button></Box>}>
        {n.active === 0 ? 'Nothing is in progress. Your finished jobs are under Shipments.'
          : `You have ${plural(n.active, 'shipment')} in progress${need === 0 ? ', and nothing is stuck' : ''}. Open one from the yard to see where it stands.`}
      </Banner>

      <Box sx={{ maxWidth: PAGE }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', lg: '1fr 1fr 1fr 1.35fr' }, gap: { xs: 1.5, sm: 2.5 }, mb: 2.5, '& > :nth-of-type(n + 3)': { gridColumn: { xs: '1 / -1', sm: 'auto' } } }}>
          <Figure Icon={DirectionsBoatIcon} tint={TINT.blue} value={n.active} label="in progress" to="/shipments" />
          <Figure Icon={AccessTimeIcon} tint={n.stuck ? TINT.amber : TINT.green} value={n.stuck} label="stuck or late" to="/shipments?show=stuck" />
          <Figure Icon={DescriptionIcon} tint={d.missing_documents_total ? TINT.amber : TINT.green} value={d.missing_documents_total} label={`${d.missing_documents_total === 1 ? 'shipment has' : 'shipments have'} papers missing`} />
          <Figure Icon={PaymentsIcon} tint={TINT.yellow} value={naira(Math.abs(owed))} label={owed < 0 ? 'paid by clients above what was charged' : 'still owed by clients'} />
        </Box>

        {!!n.unassigned && !readOnly && !solo && (
          <Panel sx={{ py: { xs: 1.5, sm: 1.5 } }}>
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
              <Badge Icon={PersonAddIcon} tint={TINT.blue} />
              <Typography sx={{ flex: '1 1 180px' }}><b>{plural(n.unassigned, 'shipment')}</b> {n.unassigned === 1 ? "isn't" : "aren't"} assigned to anyone.</Typography>
              <Button variant="outlined" size="small" {...to('/shipments?who=0')}>Assign them</Button>
            </Box>
          </Panel>
        )}

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1.7fr) minmax(0, 1fr)' }, columnGap: 2.5, alignItems: 'start' }}>
          <Box sx={{ minWidth: 0 }}>
            <Panel title="Needs attention" note={d.attention.length ? 'Demurrage comes first, then what has been stuck longest, then ships that are late.' : undefined}>
              {d.attention.length === 0 && <Typography color="text.secondary">Nothing is stuck, no free days are running out and there are no open issues.</Typography>}
              {d.attention.map((s) => (
                <Box key={s.id} sx={{ ...row, py: 1.75, position: 'relative', display: 'flex', gap: 1.5, alignItems: 'flex-start', '&:hover': { bgcolor: '#F3F8FA' } }}>
                  <CargoBox shipment={s} />
                  <Box sx={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1.2fr)' }, columnGap: 2, rowGap: 0.5 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Link {...to(`/shipments/${s.id}`)} underline="hover" color="text.primary" sx={{ ...wholeRow, fontWeight: 650, overflowWrap: 'anywhere' }}>{s.title}</Link>
                      <Typography variant="body2" color="text.secondary">{s.client_name}{!staff && !solo && `, ${s.assigned_to_name ?? 'nobody assigned'}`}</Typography>
                    </Box>
                    <Reasons s={s} />
                  </Box>
                </Box>
              ))}
              {(n.stuck > 0 || n.open_issues > 0) && (
                <Box sx={{ ...row, pt: 2, pb: 0, display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                  {n.stuck > 0 && <Button size="small" variant="outlined" {...to('/shipments?show=stuck')}>See what's stuck</Button>}
                  {n.open_issues > 0 && <Button size="small" variant="outlined" {...to('/shipments?show=issues')}>See open issues</Button>}
                </Box>
              )}
            </Panel>

            <Panel title="Missing documents">
              {d.missing_documents.length === 0 && <Typography color="text.secondary">Every shipment in progress has the papers it usually needs by now.</Typography>}
              {d.missing_documents.map((m) => (
                <Box key={m.shipment_id} sx={{ ...row, position: 'relative', display: 'flex', gap: 1.5, alignItems: 'flex-start', '&:hover': { bgcolor: '#F3F8FA' } }}>
                  <Badge Icon={DescriptionIcon} tint={TINT.amber} />
                  <Box sx={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1.2fr)' }, columnGap: 2 }}>
                    <Box sx={{ minWidth: 0 }}><Link {...to(`/shipments/${m.shipment_id}?tab=documents`)} underline="hover" color="text.primary" sx={{ ...wholeRow, fontWeight: 650, overflowWrap: 'anywhere' }}>{m.title}</Link>
                      <Typography variant="body2" color="text.secondary">{m.client_name}</Typography></Box>
                    <Typography variant="body2">{m.missing.map((k) => DOCUMENTS[k]).join(', ')}</Typography>
                  </Box>
                </Box>
              ))}
              {d.missing_documents_total > d.missing_documents.length && <Typography variant="body2" color="text.secondary" sx={row}>And {d.missing_documents_total - d.missing_documents.length} more.</Typography>}
            </Panel>

            <Panel title="Recent activity">
              {d.recent_activity.length === 0 && <Typography color="text.secondary">What {solo ? 'you do' : 'your team does'} will show up here.</Typography>}
              {d.recent_activity.map((a, i) => (
                <Box key={a.id} sx={{ position: 'relative', display: 'flex', justifyContent: 'space-between', gap: 2, pl: 3, py: 1,
                  '&::before': { content: '""', position: 'absolute', left: 4, top: i ? 0 : 18, bottom: i === d.recent_activity.length - 1 ? 'calc(100% - 18px)' : 0, width: 2, bgcolor: 'divider' },
                  '&::after': { content: '""', position: 'absolute', left: 0, top: 13, width: 10, height: 10, borderRadius: '2px', bgcolor: 'primary.main' } }}>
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
              {d.containers.map((c) => {
                const paint = CONDITIONS[c.days_left < 0 ? 'over' : c.days_left <= 3 ? 'attention' : 'moving'].paint;
                return (
                  <Box key={c.number + c.shipment_id} sx={{ ...row, position: 'relative', display: 'flex', alignItems: 'center', gap: 1.5, '&:hover': { bgcolor: '#F3F8FA' } }}>
                    <Box aria-hidden sx={{ ...steel, bgcolor: paint, width: 48, height: 36, display: 'grid', placeItems: 'center', flexShrink: 0 }}><ContainerIcon sx={{ fontSize: 22 }} /></Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}><Link {...to(`/shipments/${c.shipment_id}`)} underline="hover" color="text.primary" sx={{ ...wholeRow, fontWeight: 650, overflowWrap: 'anywhere' }}>{c.number}</Link>
                      <Typography variant="body2" color="text.secondary">Last free day {day(c.last_free_day)}</Typography></Box>
                    <Typography sx={{ fontWeight: 700, whiteSpace: 'nowrap', color: c.days_left < 0 ? RED : c.days_left <= 3 ? AMBER : 'text.primary' }}>{freeDays(c.days_left)}</Typography>
                  </Box>
                );
              })}
              {d.containers_total > d.containers.length && <Typography variant="body2" color="text.secondary" sx={row}>And {d.containers_total - d.containers.length} more with longer to go.</Typography>}
              {d.containers_without_clock > 0 && <Typography variant="body2" color="text.secondary" sx={d.containers.length ? row : undefined}>{plural(d.containers_without_clock, 'container')} landed without free days entered, so there is no warning for {d.containers_without_clock === 1 ? 'it' : 'them'}.</Typography>}
            </Panel>

            <Panel title="Where they are">
              <StageLanes counts={n.by_stage} />
            </Panel>

            <Panel title={staff ? 'Money on your jobs' : 'Money'} badge={<Badge Icon={AccountBalanceWalletIcon} tint={TINT.yellow} />}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}><Typography variant="body2">Charged</Typography><Typography variant="body2" sx={{ fontWeight: 650 }}>{naira(d.financials.total_billed)}</Typography></Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}><Typography variant="body2">Paid</Typography><Typography variant="body2" sx={{ fontWeight: 650 }}>{naira(d.financials.total_paid)}</Typography></Box>
              <Box aria-hidden sx={{ height: 10, borderRadius: '3px', bgcolor: TINT.grey, overflow: 'hidden', mt: 1.25, mb: 0.75 }}><Box sx={{ height: '100%', width: `${share * 100}%`, bgcolor: '#1B7F4B' }} /></Box>
              <Typography variant="body2" color="text.secondary">{d.financials.total_billed > 0 ? `${Math.floor(share * 100)}% of what you charged has been paid` : 'No costs entered yet'}</Typography>
            </Panel>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
