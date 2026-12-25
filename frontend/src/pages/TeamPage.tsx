import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { isAxiosError } from 'axios';
import { api } from '../services/api';
import { useAuth, useReadOnly } from '../hooks/useAuth';
import type { Invite, User } from '../types';
import { errorText } from '../components/platform/shared';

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
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        <Typography variant="h5" fontWeight={700}>Team</Typography>
        <Button variant="contained" disabled={readOnly} startIcon={<AddIcon />} onClick={() => setOpen(true)}>Invite person</Button>
      </Box>
      <Typography variant="body2" color="text.secondary" mb={3}>
        {seatsUsed} of {org?.total_seats} seats used
      </Typography>

      {members.data?.map((m) => (
        <Card key={m.id} sx={{ mb: 1 }}>
          <CardContent sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', py: '12px !important' }}>
            <Box>
              <Typography fontWeight={600}>{m.full_name}</Typography>
              <Typography variant="body2" color="text.secondary">{m.email}</Typography>
              <Typography variant="body2" color="text.secondary">Two-factor login {m.two_factor_enabled ? 'on' : 'off'}</Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              {m.role === 'owner' ? (
                <Chip label="owner" size="small" color="primary" />
              ) : (
                <>
                  {m.two_factor_enabled && <Button size="small" onClick={() => { resetPhone.reset(); setLostPhone(m); }}>Lost phone</Button>}
                  <Select size="small" value={m.role}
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
          </CardContent>
        </Card>
      ))}

      {!!invites.data?.length && (
        <>
          <Typography variant="subtitle1" fontWeight={600} mt={3} mb={1}>Pending invites</Typography>
          {invites.data.map((i) => (
            <Card key={i.id} sx={{ mb: 1 }}>
              <CardContent sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: '12px !important' }}>
                <Box>
                  <Typography>{i.email}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {i.role} · expires {new Date(i.expires_at).toLocaleDateString()}
                  </Typography>
                </Box>
                <Button size="small" color="error" onClick={() => revoke.mutate(i.id)}>Revoke</Button>
              </CardContent>
            </Card>
          ))}
        </>
      )}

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
                <MenuItem value="manager">Manager — runs shipments, records payments</MenuItem>
                <MenuItem value="staff">Staff — works only on the jobs assigned to them</MenuItem>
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
