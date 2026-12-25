import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Snackbar, TextField, Typography } from '@mui/material';
import { api, tokenStorage } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import TwoFactorSetup, { RecoveryCodes } from '../components/TwoFactorSetup';
import { Panel, errorText } from '../components/platform/shared';

function ChangePassword({ onSaved }: { onSaved: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const save = useMutation({
    mutationFn: () => api.post('/auth/change-password', { current_password: current, new_password: next }),
    onSuccess: (r) => { tokenStorage.set(r.data); setCurrent(''); setNext(''); onSaved(); },
  });
  return (
    <Panel title="Password" note="Changing it signs you out on every other device.">
      {save.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(save.error)}</Alert>}
      <Box component="form" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} sx={{ maxWidth: 400 }}>
        <TextField required fullWidth margin="dense" type="password" label="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <TextField required fullWidth margin="dense" type="password" label="New password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" helperText="At least 12 characters" />
        <Button type="submit" variant="contained" sx={{ mt: 1 }} disabled={save.isPending}>Change password</Button>
      </Box>
    </Panel>
  );
}

export default function AccountPage() {
  const { user, refreshUser } = useAuth();
  const [open, setOpen] = useState<'setup' | 'disable' | 'codes' | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [toast, setToast] = useState('');
  const close = () => { setOpen(null); setPassword(''); setCode(''); setCodes(null); confirm.reset(); };
  const confirm = useMutation({
    mutationFn: () => api.post(open === 'disable' ? '/auth/two-factor/disable' : '/auth/two-factor/recovery-codes', { password, code }),
    onSuccess: async (r) => {
      if (open === 'codes') setCodes(r.data.recovery_codes);
      else { close(); setToast('Two-factor login turned off'); await refreshUser(); }
    },
    onError: () => setCode(''),
  });
  if (!user) return null;
  const required = user.role === 'owner' || user.role === 'platform_admin';

  return (
    <Box sx={{ maxWidth: 720 }}>
      <Typography variant="h4" component="h1">Account and security</Typography>
      <Typography color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>{user.full_name}, {user.email}</Typography>
      <Panel title="Two-factor login" note={user.two_factor_enabled ? 'On. Signing in needs your password and a code from your phone.' : 'Off. Turn it on so a stolen password alone can\'t open your account.'}>
        {user.two_factor_enabled ? (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="outlined" onClick={() => setOpen('codes')}>Get new recovery codes</Button>
            <Button variant="outlined" color="error" onClick={() => setOpen('disable')}>{required ? 'Move to a new phone' : 'Turn off'}</Button>
          </Box>
        ) : <Button variant="contained" onClick={() => setOpen('setup')}>Turn on two-factor login</Button>}
      </Panel>
      <ChangePassword onSaved={() => setToast('Password changed')} />

      <Dialog open={open === 'setup'} fullWidth maxWidth="xs">
        <DialogTitle>Turn on two-factor login</DialogTitle>
        <DialogContent><TwoFactorSetup onDone={async () => { close(); await refreshUser(); setToast('Two-factor login is on'); }} /><Button sx={{ mt: 1 }} onClick={() => { close(); refreshUser(); }}>Close</Button></DialogContent>
      </Dialog>
      <Dialog open={open === 'disable' || open === 'codes'} onClose={() => !codes && close()} fullWidth maxWidth="xs">
        <DialogTitle>{open === 'codes' ? 'New recovery codes' : required ? 'Move to a new phone' : 'Turn off two-factor login'}</DialogTitle>
        <DialogContent>
          {codes ? <RecoveryCodes codes={codes} onDone={close} /> : <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{open === 'codes' ? 'Your old recovery codes stop working.' : required ? 'Your current phone stops working for this account, and you set up the new one straight away.' : 'Your password alone will be enough to sign in.'}</Typography>
            {confirm.isError && <Alert severity="error" sx={{ mb: 1 }}>{errorText(confirm.error)}</Alert>}
            <TextField fullWidth margin="dense" type="password" label="Your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <TextField fullWidth margin="dense" label="Code from your app, or a recovery code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputProps={{ maxLength: 14 }} />
          </>}
        </DialogContent>
        {!codes && <DialogActions>
          <Button onClick={close}>Cancel</Button>
          <Button variant="contained" color={open === 'codes' ? 'primary' : 'error'} disabled={!password || code.trim().length < 6 || confirm.isPending} onClick={() => confirm.mutate()}>{open === 'codes' ? 'Get new codes' : required ? 'Continue' : 'Turn off'}</Button>
        </DialogActions>}
      </Dialog>
      <Snackbar open={!!toast} autoHideDuration={4000} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}
