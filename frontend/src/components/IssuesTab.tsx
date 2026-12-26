import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Link, MenuItem, TextField, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import type { Assignee, Issue, IssueType, Shipment } from '../types';
import { ISSUES, howLong } from '../shipments';
import { downloadDocument, FILE_TYPES } from '../documents';
import { useAssignees } from './AssigneeField';
import { Badge, TINT } from './platform/look';
import { Panel, day, errorText } from './platform/shared';

/** People who can open this shipment, and so can handle its issues. */
function useHandlers(s: Shipment): Assignee[] {
  const { user } = useAuth();
  const all = useAssignees().data;
  if (user?.role === 'staff') return [{ id: user.id, full_name: user.full_name, role: user.role }];
  return (all ?? []).filter((a) => a.role !== 'staff' || a.id === s.assigned_to_id);
}

function IssueDialog({ shipment, issue, onClose, onSaved }: { shipment: Shipment; issue?: Issue; onClose: () => void; onSaved: () => void }) {
  const handlers = useHandlers(shipment);
  const { user } = useAuth();
  const [type, setType] = useState<IssueType | ''>(issue?.type ?? '');
  const [notes, setNotes] = useState(issue?.notes ?? '');
  const [handler, setHandler] = useState(String(issue ? issue.handler_id ?? '' : shipment.assigned_to_id ?? user?.id ?? ''));
  const [since, setSince] = useState('');
  const save = useMutation({
    mutationFn: async (): Promise<unknown> => {
      const body = { type, notes, handler_id: handler ? Number(handler) : null };
      return issue ? api.patch(`/shipments/${shipment.id}/issues/${issue.id}`, body)
        : api.post(`/shipments/${shipment.id}/issues`, { ...body, opened_at: since ? new Date(since).toISOString() : null });
    },
    onSuccess: onSaved,
  });
  // The current handler may be someone a staff member can't look up; keep them as a choice.
  const options = issue?.handler_id && !handlers.some((h) => h.id === issue.handler_id) ? [...handlers, { id: issue.handler_id, full_name: issue.handler_name ?? 'Current person' }] : handlers;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{issue ? 'Edit issue' : 'Record an issue'}</DialogTitle>
      <DialogContent>
        {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
        <TextField select fullWidth required margin="dense" label="What is holding it up?" value={type} onChange={(e) => setType(e.target.value as IssueType)}>
          {Object.entries(ISSUES).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField fullWidth multiline minRows={2} margin="dense" label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} inputProps={{ maxLength: 5000 }} />
        <TextField select fullWidth margin="dense" label="Who is handling it?" value={options.some((o) => String(o.id) === handler) ? handler : ''} onChange={(e) => setHandler(e.target.value)} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
          <MenuItem value="">Nobody yet</MenuItem>
          {options.map((h) => <MenuItem key={h.id} value={String(h.id)}>{h.full_name}</MenuItem>)}
        </TextField>
        {!issue && <TextField fullWidth margin="dense" type="datetime-local" label="Since when?" value={since} onChange={(e) => setSince(e.target.value)} InputLabelProps={{ shrink: true }} helperText="Leave empty if it started just now" />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!type || save.isPending} onClick={() => save.mutate()}>{issue ? 'Save changes' : 'Record issue'}</Button>
      </DialogActions>
    </Dialog>
  );
}

function IssueCard({ shipment: s, issue, onChanged }: { shipment: Shipment; issue: Issue; onChanged: () => void }) {
  const readOnly = useReadOnly();
  const file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<'edit' | 'close' | null>(null);
  const [resolution, setResolution] = useState('');
  const url = `/shipments/${s.id}/issues/${issue.id}`;
  const done = () => { setOpen(null); onChanged(); };
  const close = useMutation({ mutationFn: () => api.post(`${url}/close`, { resolution }), onSuccess: done });
  const reopen = useMutation({ mutationFn: () => api.post(`${url}/reopen`), onSuccess: done });
  const attach = useMutation({
    mutationFn: (f: File) => {
      const form = new FormData();
      form.append('file', f);
      form.append('doc_type', 'other');
      form.append('issue_id', String(issue.id));
      return api.post(`/shipments/${s.id}/documents`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: done,
  });
  const download = useMutation({ mutationFn: downloadDocument });
  const problem = reopen.error ?? attach.error ?? download.error;
  return (
    <Box sx={{ py: 2, borderTop: '1px solid', borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', gap: 1.5, minWidth: 0 }}><Badge Icon={issue.closed_at ? CheckCircleIcon : ReportProblemIcon} tint={issue.closed_at ? TINT.green : TINT.amber} /><Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 650 }}>{ISSUES[issue.type]}</Typography>
          <Typography variant="body2" sx={{ color: issue.closed_at ? 'text.secondary' : '#8A4B00', fontWeight: issue.closed_at ? 400 : 600 }}>
            {issue.closed_at ? `Took ${howLong(issue.opened_at, issue.closed_at)}, closed on ${day(issue.closed_at)}${issue.closed_by_name ? ` by ${issue.closed_by_name}` : ''}` : `Open for ${howLong(issue.opened_at)}`}
          </Typography>
        </Box></Box>
        {!readOnly && <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
          {issue.closed_at ? s.stage !== 'picked_up' && <Button size="small" onClick={() => reopen.mutate()} disabled={reopen.isPending}>Reopen</Button> : <>
            <Button size="small" onClick={() => setOpen('edit')}>Edit</Button>
            <Button size="small" onClick={() => file.current?.click()} disabled={attach.isPending}>{attach.isPending ? 'Attaching' : 'Attach file'}</Button>
            <Button size="small" variant="contained" onClick={() => { setResolution(''); close.reset(); setOpen('close'); }}>Close issue</Button>
          </>}
          <input ref={file} type="file" hidden accept={FILE_TYPES} onChange={(e) => { const f = e.target.files?.[0]; if (f) attach.mutate(f); e.target.value = ''; }} />
        </Box>}
      </Box>
      {issue.notes && <Typography sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>{issue.notes}</Typography>}
      {issue.resolution && <Typography sx={{ mt: 1, whiteSpace: 'pre-wrap' }}><b>How it was resolved:</b> {issue.resolution}</Typography>}
      {issue.documents.map((d) => <Box key={d.id}><Link component="button" variant="body2" onClick={() => download.mutate(d)}>{d.filename}</Link></Box>)}
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {issue.closed_at ? '' : `${issue.handler_name ? `${issue.handler_name} is handling it. ` : 'Nobody is handling it yet. '}`}Recorded{issue.opened_by_name ? ` by ${issue.opened_by_name}` : ''}, started {day(issue.opened_at)}
      </Typography>
      {problem && <Alert severity="error" sx={{ mt: 1 }}>{errorText(problem)}</Alert>}
      {open === 'edit' && <IssueDialog shipment={s} issue={issue} onClose={() => setOpen(null)} onSaved={done} />}
      <Dialog open={open === 'close'} onClose={() => setOpen(null)} fullWidth maxWidth="xs">
        <DialogTitle>Close this issue</DialogTitle>
        <DialogContent>
          {close.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(close.error)}</Alert>}
          <TextField autoFocus required fullWidth multiline minRows={2} margin="dense" label="How was it resolved?" value={resolution} onChange={(e) => setResolution(e.target.value)} inputProps={{ maxLength: 5000 }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(null)}>Cancel</Button>
          <Button variant="contained" disabled={!resolution.trim() || close.isPending} onClick={() => close.mutate()}>Close issue</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default function IssuesTab({ shipment: s }: { shipment: Shipment }) {
  const qc = useQueryClient();
  const readOnly = useReadOnly();
  const [adding, setAdding] = useState(false);
  const { data, isLoading, error } = useQuery<Issue[]>({ queryKey: ['issues', s.id], queryFn: () => api.get(`/shipments/${s.id}/issues`).then((r) => r.data) });
  const changed = () => {
    for (const key of [['issues', s.id], ['shipment', String(s.id)], ['documents', s.id], ['shipments'], ['dashboard']]) qc.invalidateQueries({ queryKey: key });
  };
  if (isLoading) return <CircularProgress />;
  if (error || !data) return <Alert severity="error">{errorText(error)}</Alert>;
  const openOnes = data.filter((i) => !i.closed_at);
  const closed = data.filter((i) => i.closed_at);
  return (
    <>
      <Panel title="Open issues" note="What is holding this shipment up, who is dealing with it and for how long."
        action={!readOnly && s.stage !== 'picked_up' && <Button size="small" variant="contained" sx={{ whiteSpace: 'nowrap' }} onClick={() => setAdding(true)}>Record an issue</Button>}>
        {openOnes.length ? openOnes.map((i) => <IssueCard key={i.id} shipment={s} issue={i} onChanged={changed} />) : <Typography color="text.secondary">Nothing is holding this shipment up.</Typography>}
      </Panel>
      {closed.length > 0 && <Panel title="Resolved">{closed.map((i) => <IssueCard key={i.id} shipment={s} issue={i} onChanged={changed} />)}</Panel>}
      {adding && <IssueDialog shipment={s} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); changed(); }} />}
    </>
  );
}
