import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import MailIcon from '@mui/icons-material/MailOutline';
import ShieldIcon from '@mui/icons-material/Shield';
import { isAxiosError } from 'axios';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import type { Invite, User } from '../types';
import { CRANE, NAVY } from '../theme';
import { Badge, BandBar, Banner, PAGE, PersonCircle, TINT, yellowButton } from '../components/platform/look';
import { Panel, day, errorText } from '../components/platform/shared';

export default function TeamPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const org = user?.organisation;
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'manager' | 'staff'>('staff');
  const [err, setErr] = useState('');
  const [link, setLink] = useState('');
  const [sent, setSent] = useState(false);
  const [lostPhone, setLostPhone] = useState<User | null>(null);

  const members = useQuery<User[]>({ queryKey: ['members'], queryFn: () => api.get('/team/members').then((r) => r.data) });
  const invites = useQuery<Invite[]>({ queryKey: ['invites'], queryFn: () => api.get('/team/invites').then((r) => r.data) });

  const invite = useMutation({
    mutationFn: () => api.post('/team/invites', { email, role }).then((r) => r.data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['invites'] });
      if (data.token) setLink(`${window.location.origin}/accept-invite?token=${encodeURIComponent(data.token)}`);
      else setSent(true);
      setErr('');
    },
    onError: (e) => {
      const d = isAxiosError(e) ? e.response?.data?.detail : null;
      setErr(typeof d === 'string' ? d : 'Could not create the invite.');
    },
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: object }) => api.patch(`/team/members/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
  const resetPhone = useMutation({
    mutationFn: (id: number) => api.post(`/team/members/${id}/reset-two-factor`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['members'] }); setLostPhone(null); },
  });
  const revoke = useMutation({
    mutationFn: (id: number) => api.delete(`/team/invites/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invites'] }),
  });

  const close = () => { setOpen(false); setEmail(''); setLink(''); setSent(false); setErr(''); setRole('staff'); };

  if (members.isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  const seatsUsed = (members.data?.filter((m) => m.is_active).length ?? 0) + (invites.data?.length ?? 0);

  return (
    <Box>
      <Banner title="Team" actions={<Button variant="contained" sx={{ ...yellowButton, '&.Mui-disabled': { bgcolor: 'rgba(255,255,255,.2)', color: 'rgba(255,255,255,.7)' } }} disabled={readOnly} startIcon={<AddIcon />} onClick={() => setOpen(true)}>Invite person</Button>}
        below={<Box sx={{ maxWidth: 360 }}><Typography variant="body2" sx={{ mb: 0.75 }}>{seatsUsed} of {org?.total_seats} seats used</Typography><BandBar share={seatsUsed / (org?.total_seats || 1)} /></Box>}>
        The people who work with you. Managers run shipments and record payments. Staff see only the jobs assigned to them.
      </Banner>
      <Box sx={{ maxWidth: PAGE }}>
      {update.isError && <Alert severity="error" sx={{ mb: 2.5 }}>{errorText(update.error)}</Alert>}

      <Panel title="People">
        {members.data?.map((m) => (
          <Box key={m.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', columnGap: 2, rowGap: 1, flexWrap: 'wrap', py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', minWidth: 0, flex: '1 1 260px', opacity: m.is_active ? 1 : 0.65 }}>
              <PersonCircle name={m.full_name} />
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 650 }}>{m.full_name}{m.id === user?.id && ' (you)'}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{m.email}</Typography>
                <Typography variant="body2" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
                  <ShieldIcon sx={{ fontSize: 16, color: m.two_factor_enabled ? '#1B7F4B' : '#8296A5' }} />Two-factor login {m.two_factor_enabled ? 'on' : 'off'}
                </Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', pl: { xs: 6.5, sm: 0 } }}>
              {m.role === 'owner' ? (
                <Chip label="Owner" size="small" sx={{ bgcolor: CRANE, color: NAVY, fontWeight: 650 }} />
              ) : (
                <>
                  {m.two_factor_enabled && <Button size="small" onClick={() => { resetPhone.reset(); setLostPhone(m); }}>Lost phone</Button>}
                  <Select size="small" value={m.role} inputProps={{ 'aria-label': `Role of ${m.full_name}` }}
                    onChange={(e) => update.mutate({ id: m.id, body: { role: e.target.value } })}>
                    <MenuItem value="manager">Manager</MenuItem>
                    <MenuItem value="staff">Staff</MenuItem>
                  </Select>
                  <Chip clickable size="small" label={m.is_active ? 'Active' : 'Disabled'}
                    color={m.is_active ? 'success' : 'error'}
                    onClick={() => update.mutate({ id: m.id, body: { is_active: !m.is_active } })} />
                </>
              )}
            </Box>
          </Box>
        ))}
      </Panel>

      {!!invites.data?.length && (
        <Panel title="Pending invites" note="Each one holds a seat until it is accepted, revoked or runs out.">
          {invites.data.map((i) => (
            <Box key={i.id} sx={{ display: 'flex', gap: 1.5, alignItems: 'center', py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
              <Badge Icon={MailIcon} tint={TINT.yellow} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontWeight: 650, overflowWrap: 'anywhere' }}>{i.email}</Typography>
                <Typography variant="body2" color="text.secondary">{i.role === 'manager' ? 'Manager' : 'Staff'}, link works until {day(i.expires_at)}</Typography>
              </Box>
              <Button size="small" color="error" onClick={() => revoke.mutate(i.id)}>Revoke</Button>
            </Box>
          ))}
        </Panel>
      )}
      </Box>

      <Dialog open={open} onClose={close} maxWidth="xs" fullWidth>
        <DialogTitle>Invite person</DialogTitle>
        <DialogContent>
          {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
          {sent ? (
            <Alert severity="success">Invitation sent to {email}. The link works once, for 7 days. If it doesn't arrive, revoke it and invite them again.</Alert>
          ) : link ? (
            <>
              <Alert severity="success" sx={{ mb: 2 }}>
                Send this link to {email}. It works once, for 7 days, and is shown only now.
              </Alert>
              <TextField fullWidth multiline value={link} InputProps={{ readOnly: true }} />
              <Button sx={{ mt: 1 }} onClick={() => navigator.clipboard.writeText(link)}>Copy link</Button>
            </>
          ) : (
            <>
              <TextField label="Email" type="email" fullWidth value={email} sx={{ mt: 1, mb: 2 }}
                onChange={(e) => setEmail(e.target.value)} />
              <Select fullWidth value={role} onChange={(e) => setRole(e.target.value as 'manager' | 'staff')}>
                <MenuItem value="manager">Manager: runs shipments, records payments</MenuItem>
                <MenuItem value="staff">Staff: works only on the jobs assigned to them</MenuItem>
              </Select>
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>{link || sent ? 'Done' : 'Cancel'}</Button>
          {!link && !sent && <Button variant="contained" disabled={!email || invite.isPending} onClick={() => invite.mutate()}>Create invite</Button>}
        </DialogActions>
      </Dialog>
      <Dialog open={!!lostPhone} onClose={() => setLostPhone(null)} maxWidth="xs">
        <DialogTitle>Reset two-factor login for {lostPhone?.full_name}?</DialogTitle>
        <DialogContent>
          {resetPhone.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(resetPhone.error)}</Alert>}
          <Typography>Do this if they lost their phone and their recovery codes. They are signed out and can sign in with just their password until they set it up again.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLostPhone(null)}>Cancel</Button>
          <Button variant="contained" color="error" disabled={resetPhone.isPending} onClick={() => resetPhone.mutate(lostPhone!.id)}>Reset</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
