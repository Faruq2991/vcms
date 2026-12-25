import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Alert, Box, Button, Link, TextField } from '@mui/material';
import { api, tokenStorage } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import AuthShell from '../components/AuthShell';
import { errorText } from '../components/platform/shared';

const back = <Link component={RouterLink} to="/login">Back to sign in</Link>;

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => api.post('/auth/forgot-password', { email }) });
  if (send.isSuccess) {
    return <AuthShell title="Check your email" footer={back} intro={<>If {email} has an account, a link to choose a new password is on its way. It expires in 1 hour. If nothing arrives in a few minutes, check your spam folder.</>} />;
  }
  return (
    <AuthShell title="Reset your password" intro="Enter the email you sign in with and we'll send you a link." footer={back}>
      {send.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(send.error)}</Alert>}
      <Box component="form" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate(); }}>
        <TextField autoFocus required fullWidth label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" sx={{ mb: 2 }} />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={send.isPending}>Send reset link</Button>
      </Box>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const token = useSearchParams()[0].get('token') ?? '';
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const save = useMutation({
    mutationFn: () => api.post('/auth/reset-password', { token, password }),
    onSuccess: () => { logout(); navigate('/login', { state: { notice: 'Password changed. Sign in with your new one.' } }); },
  });
  const differs = !!again && again !== password;
  return (
    <AuthShell title="Choose a new password" intro="This signs you out on every device." footer={<Link component={RouterLink} to="/forgot-password">Send me a new link</Link>}>
      {!token && <Alert severity="error" sx={{ mb: 2 }}>This link is incomplete. Open the full link from the email.</Alert>}
      {save.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(save.error)}</Alert>}
      <Box component="form" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!differs) save.mutate(); }}>
        <TextField required fullWidth label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" helperText="At least 12 characters" sx={{ mb: 2 }} />
        <TextField required fullWidth label="New password again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" error={differs} helperText={differs ? "These don't match" : ' '} sx={{ mb: 1 }} />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={save.isPending || !token || differs}>Save new password</Button>
      </Box>
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const token = useSearchParams()[0].get('token') ?? '';
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  // A click is needed so that email scanners opening the link don't use it up.
  const confirm = useMutation({
    mutationFn: () => api.post('/auth/verify-email', { token }),
    onSuccess: async () => {
      if (tokenStorage.getAccess()) { await refreshUser(); navigate('/'); }
      else navigate('/login', { state: { notice: 'Email confirmed. You can sign in now.' } });
    },
  });
  return (
    <AuthShell title="Confirm your email" intro="One click and you're done." footer={back}>
      {!token && <Alert severity="error" sx={{ mb: 2 }}>This link is incomplete. Open the full link from the email.</Alert>}
      {confirm.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(confirm.error)}</Alert>}
      <Button variant="contained" size="large" fullWidth disabled={!token || confirm.isPending} onClick={() => confirm.mutate()}>Confirm my email</Button>
    </AuthShell>
  );
}
