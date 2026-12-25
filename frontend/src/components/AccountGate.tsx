import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Alert, Box, Button, Link, TextField } from '@mui/material';
import { api } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import AuthShell from './AuthShell';
import TwoFactorSetup from './TwoFactorSetup';
import { errorText } from './platform/shared';

function ConfirmEmail({ signOut }: { signOut: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const [changing, setChanging] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const resend = useMutation({ mutationFn: () => api.post('/auth/resend-verification') });
  const change = useMutation({
    mutationFn: () => api.post('/auth/change-email', { email, password }),
    onSettled: () => refreshUser(),
    onSuccess: () => { setChanging(false); setPassword(''); resend.reset(); },
  });
  return (
    <AuthShell title="Check your email" intro={<>We sent a link to <b>{user?.email}</b>. Open it to confirm your address, then come back here.</>} footer={signOut}>
      {resend.isSuccess && <Alert severity="success" sx={{ mb: 2 }}>Sent again. Check your spam folder too.</Alert>}
      {change.isSuccess && !changing && <Alert severity="success" sx={{ mb: 2 }}>Address changed and a new link sent.</Alert>}
      {(resend.isError || change.isError) && <Alert severity="error" sx={{ mb: 2 }}>{errorText(change.error ?? resend.error)}</Alert>}
      {changing ? (
        <Box component="form" onSubmit={(e: FormEvent) => { e.preventDefault(); change.mutate(); }}>
          <TextField autoFocus required fullWidth type="email" label="Correct email" value={email} onChange={(e) => setEmail(e.target.value)} sx={{ mb: 2 }} />
          <TextField required fullWidth type="password" label="Your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" sx={{ mb: 2 }} />
          <Button type="submit" variant="contained" fullWidth disabled={change.isPending}>Change and send a new link</Button>
        </Box>
      ) : (
        <>
          <Button variant="contained" size="large" fullWidth onClick={() => refreshUser()}>I've confirmed it</Button>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 2 }}>
            <Link component="button" variant="body2" disabled={resend.isPending} onClick={() => { change.reset(); resend.mutate(); }}>Send the link again</Link>
            <Link component="button" variant="body2" onClick={() => { setChanging(true); resend.reset(); }}>Wrong address?</Link>
          </Box>
        </>
      )}
    </AuthShell>
  );
}

/** Holds a signed-in person at whatever they still have to do. The server enforces the same rules. */
export default function AccountGate({ children }: { children: ReactNode }) {
  const { user, logout, refreshUser } = useAuth();
  const signOut = <Link component="button" onClick={logout}>Sign out</Link>;
  const needsSetup = !!user?.must_set_up_two_factor;
  // Stay on the setup screen until it is finished. Otherwise the account refreshing in the
  // background would close it while the recovery codes are still being saved.
  const [settingUp, setSettingUp] = useState(needsSetup);
  useEffect(() => { if (needsSetup) setSettingUp(true); }, [needsSetup]);
  if (user?.must_verify_email) return <ConfirmEmail signOut={signOut} />;
  if (user && (needsSetup || settingUp)) {
    return (
      <AuthShell title="Protect your account" footer={signOut}
        intro={user.role === 'platform_admin' ? 'You manage every customer account, so a password alone isn\'t enough. Two-factor login asks for a code from your phone as well.' : 'As the owner you control your team, billing and records, so a password alone isn\'t enough. Two-factor login asks for a code from your phone as well.'}>
        <TwoFactorSetup onDone={async () => { await refreshUser(); setSettingUp(false); }} />
      </AuthShell>
    );
  }
  return <>{children}</>;
}
