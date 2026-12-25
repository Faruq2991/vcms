import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, TextField } from '@mui/material';
import { useAuth } from '../hooks/useAuth';
import AuthShell from '../components/AuthShell';
import { errorText } from '../components/platform/shared';

export default function AcceptInvitePage() {
  const token = useSearchParams()[0].get('token') ?? '';
  const { acceptInvite } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await acceptInvite(token, fullName, password);
      navigate('/');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Join your team" intro="Set your name and a password to get started.">
      {!token && <Alert severity="error" sx={{ mb: 2 }}>This invite link is incomplete. Open the full link you were sent.</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box component="form" onSubmit={submit}>
        <TextField label="Your full name" fullWidth required value={fullName} onChange={(e) => setFullName(e.target.value)} sx={{ mb: 2 }} autoComplete="name" />
        <TextField label="Password" type="password" fullWidth required value={password} onChange={(e) => setPassword(e.target.value)} sx={{ mb: 2 }} autoComplete="new-password" helperText="At least 12 characters" />
        <Button type="submit" variant="contained" fullWidth size="large" disabled={busy || !token}>Join</Button>
      </Box>
    </AuthShell>
  );
}
