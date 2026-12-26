import { useState, type FormEvent } from 'react';
import { Link as RouterLink, Navigate, useLocation } from 'react-router-dom';
import { Alert, Box, Button, Checkbox, FormControlLabel, Link, TextField, Typography } from '@mui/material';
import { useAuth, type Challenge } from '../hooks/useAuth';
import { NAME } from '../components/Brand';
import AuthShell from '../components/AuthShell';
import { errorText } from '../components/platform/shared';

export default function LoginPage() {
  const { user, login, answerTwoFactor } = useAuth();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [trust, setTrust] = useState(false);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const run = async (e: FormEvent, action: () => Promise<void>) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (err) {
      const text = errorText(err);
      if (/invalid or expired token|sign in again/i.test(text)) {
        setChallenge(null);
        setError('That took too long. Sign in again.');
      } else setError(text);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return (
      <AuthShell title="Enter your code" intro={recovery ? 'Use one of the recovery codes you saved. Each one works once.' : `Open your authenticator app and enter the 6-digit code for ${NAME}.`}
        footer={<>
          <Link component="button" type="button" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }}>{recovery ? 'Use my authenticator app' : "I don't have my phone"}</Link>
          <Box sx={{ mt: 1 }}><Link component="button" type="button" onClick={() => { setChallenge(null); setTrust(false); setCode(''); setError(''); }}>Sign in as someone else</Link></Box>
        </>}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Box component="form" onSubmit={(e) => run(e, () => answerTwoFactor(challenge.token, code, trust && !recovery))}>
          <TextField key={String(recovery)} autoFocus required fullWidth label={recovery ? 'Recovery code' : '6-digit code'} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code"
            inputProps={{ inputMode: recovery ? 'text' : 'numeric', maxLength: recovery ? 14 : 7 }} sx={{ mb: 2 }} />
          {challenge.canTrust && !recovery && (
            <FormControlLabel sx={{ mb: 2, alignItems: 'flex-start' }} control={<Checkbox checked={trust} onChange={(e) => setTrust(e.target.checked)} sx={{ mt: -1 }} />}
              label={<>Don't ask for a code on this device for 30 days
                <Typography variant="body2" color="text.secondary">Only tick this on your own phone or computer. You'll still need your password.</Typography></>} />
          )}
          <Button type="submit" variant="contained" size="large" fullWidth disabled={busy || code.trim().length < 6}>Sign in</Button>
        </Box>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Sign in" footer={<>New here? <Link component={RouterLink} to="/signup">Create an account</Link></>}>
      {notice && !error && <Alert severity="success" sx={{ mb: 2 }}>{notice}</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box component="form" onSubmit={(e) => run(e, async () => { const c = await login(email, password); if (c) { setChallenge(c); setPassword(''); } })}>
        <TextField autoFocus required fullWidth label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" sx={{ mb: 2 }} />
        <TextField required fullWidth label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" sx={{ mb: 1 }} />
        <Box sx={{ mb: 2.5 }}><Link component={RouterLink} to="/forgot-password" variant="body2">Forgot your password?</Link></Box>
        <Button type="submit" variant="contained" size="large" fullWidth disabled={busy}>Sign in</Button>
      </Box>
    </AuthShell>
  );
}
