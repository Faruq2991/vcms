import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import CheckIcon from '@mui/icons-material/Check';
import DirectionsBoatIcon from '@mui/icons-material/DirectionsBoat';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import WarningIcon from '@mui/icons-material/Warning';
import { api } from '../services/api';
import { useReadOnly } from '../hooks/useAuth';
import type { Shipment, Stage } from '../types';
import { ISSUES, STAGES, STAGE_ORDER, due, howLong, needsPaar, nextStage, todayIso } from '../shipments';
import { CRANE } from '../theme';
import { CONDITIONS } from './cargo';
import { steel } from './platform/look';
import PaarTrack from './PaarTrack';
import { day, errorText } from './platform/shared';

export default function StageProgress({ shipment: s }: { shipment: Shipment }) {
  const qc = useQueryClient();
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<Stage | ''>('');
  const [reason, setReason] = useState('');
  const [landed, setLanded] = useState(todayIso());
  const at = STAGE_ORDER.indexOf(s.stage);
  const next = nextStage(s);
  const waitsForPaar = (k: Stage) => needsPaar(k) && !!s.paar_status && s.paar_status !== 'approved' && STAGE_ORDER.indexOf(k) > at;
  const landing = s.stage === 'in_transit' && !!target; // leaving "in transit" means it has landed
  const goingBack = !!target && STAGE_ORDER.indexOf(target) < at;

  const move = useMutation({
    mutationFn: (v: { stage: Stage; reason?: string; arrival_date?: string }) => api.post<Shipment>(`/shipments/${s.id}/stage`, v),
    onSuccess: (r) => {
      qc.setQueryData(['shipment', String(s.id)], r.data);
      qc.invalidateQueries({ queryKey: ['shipments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setOpen(false);
    },
  });

  // An old warning such as "close the open issues" no longer applies once something changed.
  const { reset } = move;
  useEffect(() => { reset(); }, [reset, s.stage, s.open_issues.length]);

  const choose = (stage: Stage | '') => { setTarget(stage); setReason(''); setLanded(todayIso()); move.reset(); setOpen(true); };
  const Here = s.stage === 'in_transit' ? DirectionsBoatIcon : LocalShippingIcon;
  const late = s.stuck_on.includes('late');
  const stuck = s.stuck_on.includes('stage');
  const situation = s.stage === 'picked_up' ? 'Finished. The cargo has left the port.'
    : s.stage === 'in_transit' ? (!s.arrival_date ? 'On its way. Add the expected arrival date under Edit details, and we will tell you when it is late.'
      : late ? <b>It was expected on {day(s.arrival_date)}. Has it arrived?</b> : `On its way. ${due(s.arrival_date)}, on ${day(s.arrival_date)}.`)
    : stuck ? <b>Stuck at {STAGES[s.stage].label} for {howLong(s.stage_changed_at)}.</b>
    : `${STAGES[s.stage].meaning}. Here for ${howLong(s.stage_changed_at)}.`;

  return (
    <Box sx={{ bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider', borderRadius: '10px', p: { xs: 2, sm: 2.5 }, mb: 2.5 }}>
      <Box component="ol" sx={{ listStyle: 'none', p: 0, m: 0, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: { xs: 1, md: '4px' } }}>
        {STAGE_ORDER.map((k) => {
          const i = STAGE_ORDER.indexOf(k);
          const done = i < at || s.stage === 'picked_up';
          const here = i === at;
          return (
            <Box component="li" key={k} aria-current={here ? 'step' : undefined} sx={{ flex: 1, display: { xs: 'flex', md: 'block' }, alignItems: 'center', gap: 1.25 }}>
              <Box aria-hidden sx={{ height: { xs: 26, md: 32 }, width: { xs: 44, md: '100%' }, display: 'grid', placeItems: 'center', flexShrink: 0,
                ...(done || here ? { ...steel, bgcolor: s.stage === 'picked_up' ? CONDITIONS.released.paint : here ? (stuck || late ? CONDITIONS.attention.paint : CRANE) : CONDITIONS.moving.paint } : { border: '1px dashed #A9BAC6', borderRadius: '3px' }) }}>
                {here && s.stage !== 'picked_up' ? (stuck || late ? <WarningIcon sx={{ fontSize: 18 }} /> : <Here sx={{ fontSize: 18 }} />) : done && <CheckIcon sx={{ fontSize: 18 }} />}
              </Box>
              <Typography variant="body2" sx={{ mt: { md: 0.75 }, display: 'flex', fontWeight: here ? 700 : 400, color: done || here ? 'text.primary' : 'text.secondary' }}>
                {STAGES[k].label}{done && !here && <Box component="span" sx={visuallyHidden}>, done</Box>}
              </Typography>
            </Box>
          );
        })}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap', mt: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          {(stuck || late) && <WarningIcon sx={{ color: '#B45309' }} />}
          <Typography>
            {situation}
            {next && waitsForPaar(next) && <Typography component="span" sx={{ display: 'block' }}>Duty can be paid once the PAAR is approved.</Typography>}
            {s.stage !== 'picked_up' && s.open_issues.map((i) => <Typography key={i.type + i.opened_at} component="span" sx={{ display: 'block' }}>{ISSUES[i.type]}, {howLong(i.opened_at)}</Typography>)}
          </Typography>
        </Box>
        {!readOnly && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button onClick={() => choose('')}>Other stage</Button>
            {next && <Button variant="contained" disabled={move.isPending || waitsForPaar(next)} onClick={() => (s.stage === 'in_transit' ? choose(next) : move.mutate({ stage: next }))}>Move to {STAGES[next].label}</Button>}
          </Box>
        )}
      </Box>
      {move.isError && !open && <Alert severity="error" sx={{ mt: 1.5 }}>{errorText(move.error)}</Alert>}
      {s.paar_status && <PaarTrack shipment={s} />}

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{landing && target === 'arrived' ? 'It has arrived' : 'Move to another stage'}</DialogTitle>
        <DialogContent>
          {move.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(move.error)}</Alert>}
          <TextField select fullWidth margin="dense" label="New stage" value={target} onChange={(e) => setTarget(e.target.value as Stage)}>
            {STAGE_ORDER.filter((k) => k !== s.stage).map((k) => <MenuItem key={k} value={k} disabled={waitsForPaar(k)}>{STAGES[k].label}{STAGE_ORDER.indexOf(k) < at && ' (back)'}{waitsForPaar(k) && ' (needs PAAR)'}</MenuItem>)}
          </TextField>
          {landing && <TextField fullWidth required margin="dense" type="date" label="Day it arrived" value={landed} onChange={(e) => setLanded(e.target.value)} InputLabelProps={{ shrink: true }} inputProps={{ max: todayIso() }}
            helperText={s.arrival_date ? `It was expected on ${day(s.arrival_date)}` : ' '} />}
          {target === 'in_transit' && <Typography variant="body2" sx={{ my: 1 }}>The arrival date will be cleared. Enter the new expected date under Edit details.</Typography>}
          {target && <TextField fullWidth multiline minRows={2} margin="dense" required={goingBack} label={goingBack ? 'Why is it going back?' : 'Note (optional)'} value={reason} onChange={(e) => setReason(e.target.value)} inputProps={{ maxLength: 500 }}
            helperText={goingBack ? "This is kept in the shipment's history" : ' '} />}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={!target || move.isPending || (goingBack && !reason.trim()) || (landing && (!landed || landed > todayIso()))} onClick={() => move.mutate({ stage: target as Stage, reason, ...(landing && { arrival_date: landed }) })}>{landing && target === 'arrived' ? 'Mark as arrived' : 'Move shipment'}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
