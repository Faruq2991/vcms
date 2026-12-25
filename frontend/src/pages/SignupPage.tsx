import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Link, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useAuth } from '../hooks/useAuth';
import AuthShell from '../components/AuthShell';
import { errorText } from '../components/platform/shared';

export default function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [type, setType] = useState<'individual' | 'company'>('company');
  const [f, setF] = useState({ organisation_name: '', full_name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = (k: keyof typeof f, label: string, extra: object = {}) => (
    <TextField required fullWidth label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} sx={{ mb: 2 }} {...extra} />
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signup({ ...f, account_type: type, organisation_name: type === 'company' ? f.organisation_name : undefined });
      navigate('/');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create your account" intro="Free for 30 days. No card needed." footer={<>Already have an account? <Link component={RouterLink} to="/login">Sign in</Link></>}>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <ToggleButtonGroup exclusive fullWidth size="small" value={type} sx={{ mb: 2.5 }} onChange={(_, v) => v && setType(v)} aria-label="Account type">
        <ToggleButton value="company">Company</ToggleButton>
        <ToggleButton value="individual">Just me</ToggleButton>
      </ToggleButtonGroup>
      <Box component="form" onSubmit={submit}>
        {type === 'company' && field('organisation_name', 'Company name', { autoComplete: 'organization' })}
        {field('full_name', 'Your full name', { autoComplete: 'name' })}
        {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
        {field('password', 'Password', { type: 'password', autoComplete: 'new-password', helperText: 'At least 12 characters' })}
        <Button type="submit" variant="contained" size="large" fullWidth disabled={busy}>Create account</Button>
      </Box>
    </AuthShell>
  );
}
