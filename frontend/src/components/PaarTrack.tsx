import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import HourglassTopIcon from '@mui/icons-material/HourglassTop';
import WarningIcon from '@mui/icons-material/Warning';
import { visuallyHidden } from '@mui/utils';
import { api } from '../services/api';
import { useReadOnly } from '../hooks/useAuth';
import type { PaarStatus, Shipment } from '../types';
import { PAAR, PAAR_ORDER, howLong, needsPaar } from '../shipments';
import { CRANE } from '../theme';
import { CONDITIONS } from './cargo';
import { steel } from './platform/look';
import { day, errorText } from './platform/shared';

/** The PAAR has its own short track: it can finish while the ship is at sea or after it lands. */
export default function PaarTrack({ shipment: s }: { shipment: Shipment }) {
  const qc = useQueryClient();
  const readOnly = useReadOnly();
  const [target, setTarget] = useState<PaarStatus | '' | null>(null); // null = dialog closed
  const [number, setNumber] = useState('');
  const [reason, setReason] = useState('');
  const status = s.paar_status!;
  const at = PAAR_ORDER.indexOf(status);
  const next = PAAR_ORDER[at + 1];
  const goingBack = !!target && PAAR_ORDER.indexOf(target) < at;
  const waiting = s.stuck_on.includes('paar');
  const save = useMutation({
    mutationFn: (v: { status: PaarStatus; number?: string; reason?: string }) => api.post<Shipment>(`/shipments/${s.id}/paar`, v),
    onSuccess: (r) => {
      qc.setQueryData(['shipment', String(s.id)], r.data);
      for (const key of ['shipments', 'dashboard']) qc.invalidateQueries({ queryKey: [key] });
      setTarget(null);
    },
  });
  const open = (to: PaarStatus | '') => { save.reset(); setNumber(s.paar_number ?? ''); setReason(''); setTarget(to); };

  return (
    <Box sx={{ mt: 2.5, pt: 2, borderTop: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between', columnGap: 3, rowGap: 1.5, flexWrap: 'wrap' }}>
      <Box sx={{ flex: '1 1 320px', maxWidth: 560 }}>
        <Box component="ol" aria-label="PAAR" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
          {(['applied', 'approved'] as const).map((k) => {
            const done = PAAR_ORDER.indexOf(k) <= at;
            const here = k === status && k === 'applied'; // applied, and waiting for the approval
            return (
              <Box component="li" key={k} aria-current={k === status ? 'step' : undefined}>
                <Box aria-hidden sx={{ height: 26, display: 'grid', placeItems: 'center',
                  ...(done ? { ...steel, bgcolor: waiting && here ? CONDITIONS.attention.paint : here ? CRANE : CONDITIONS.released.paint } : { border: '1px dashed #A9BAC6', borderRadius: '3px' }) }}>
                  {done && (waiting && here ? <WarningIcon sx={{ fontSize: 16 }} /> : here ? <HourglassTopIcon sx={{ fontSize: 16 }} /> : <CheckIcon sx={{ fontSize: 16 }} />)}
                </Box>
                <Typography variant="body2" sx={{ mt: 0.5, fontWeight: k === status ? 700 : 400, color: done ? 'text.primary' : 'text.secondary' }}>{PAAR[k]}{done && !here && <Box component="span" sx={visuallyHidden}>, done</Box>}</Typography>
              </Box>
            );
          })}
        </Box>
        <Typography variant="body2" sx={{ mt: 0.75, ...(waiting ? { color: '#8A4B00', fontWeight: 600 } : { color: 'text.secondary' }) }}>
          {status === 'not_applied' ? "Not applied for yet. You don't have to wait for the ship, but duty can't be paid without it."
            : status === 'applied' ? (s.paar_changed_at ? `Waiting for approval, ${howLong(s.paar_changed_at)} so far.` : 'Waiting for approval.')
            : `${s.paar_changed_at ? `Approved on ${day(s.paar_changed_at)}` : 'Approved'}${s.paar_number ? `, number ${s.paar_number}` : ''}.`}
        </Typography>
      </Box>
      {!readOnly && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {!(status === 'approved' && needsPaar(s.stage)) && status !== 'not_applied' && <Button onClick={() => open('')}>Change PAAR</Button>}
          {next && <Button variant="outlined" disabled={save.isPending} onClick={() => (next === 'approved' ? open(next) : save.mutate({ status: next }))}>{next === 'approved' ? 'PAAR is approved' : 'I have applied'}</Button>}
        </Box>
      )}
      {save.isError && target === null && <Alert severity="error" sx={{ width: '100%' }}>{errorText(save.error)}</Alert>}

      <Dialog open={target !== null} onClose={() => setTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle>PAAR</DialogTitle>
        <DialogContent>
          {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
          <TextField select fullWidth margin="dense" label="PAAR status" value={target ?? ''} onChange={(e) => setTarget(e.target.value as PaarStatus)}>
            {PAAR_ORDER.filter((k) => k !== status && !(status === 'not_applied' && k === 'approved')).map((k) => <MenuItem key={k} value={k}>{PAAR[k]}{PAAR_ORDER.indexOf(k) < at && ' (back)'}</MenuItem>)}
          </TextField>
          {target === 'approved' && <TextField fullWidth margin="dense" label="PAAR number (optional)" value={number} onChange={(e) => setNumber(e.target.value)} inputProps={{ maxLength: 50 }} />}
          {goingBack && <TextField required fullWidth multiline minRows={2} margin="dense" label="Why is it going back?" value={reason} onChange={(e) => setReason(e.target.value)} inputProps={{ maxLength: 500 }} helperText="This is kept in the shipment's history" />}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTarget(null)}>Cancel</Button>
          <Button variant="contained" disabled={!target || save.isPending || (goingBack && !reason.trim())} onClick={() => save.mutate({ status: target as PaarStatus, number, reason })}>Save PAAR</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
