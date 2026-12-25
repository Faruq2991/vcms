import React, { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Alert, Box, Button, CircularProgress, Link, Paper, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import { isAxiosError } from 'axios';
import { useAuth } from '../hooks/useAuth';

function errorMessage(err: unknown): string {
  if (isAxiosError(err)) {
    const d = err.response?.data?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d) && d[0]?.msg) return String(d[0].msg).replace(/^Value error, /, '');
    if (err.response?.status === 429) return 'Too many attempts. Please wait and try again.';
  }
  return 'Something went wrong. Please try again.';
}

export default function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [type, setType] = useState<'individual' | 'company'>('company');
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signup({
        full_name: fullName, email, password, account_type: type,
        organisation_name: type === 'company' ? orgName : undefined,
      });
      navigate('/');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'grey.100', px: 2, py: 4 }}>
      <Paper elevation={3} sx={{ p: 4, width: '100%', maxWidth: 440 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <DirectionsCarIcon color="primary" fontSize="large" />
          <Typography variant="h5" fontWeight={700}>Create your account</Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" mb={3}>30-day free trial. No card needed.</Typography>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        <ToggleButtonGroup
          exclusive fullWidth size="small" value={type} sx={{ mb: 3 }}
          onChange={(_, v) => v && setType(v)}
        >
          <ToggleButton value="company">Company</ToggleButton>
          <ToggleButton value="individual">Just me</ToggleButton>
        </ToggleButtonGroup>

        <Box component="form" onSubmit={submit}>
          {type === 'company' && (
            <TextField label="Company name" fullWidth required value={orgName}
              onChange={(e) => setOrgName(e.target.value)} sx={{ mb: 2 }} />
          )}
          <TextField label="Your full name" fullWidth required value={fullName}
            onChange={(e) => setFullName(e.target.value)} sx={{ mb: 2 }} autoComplete="name" />
          <TextField label="Email" type="email" fullWidth required value={email}
            onChange={(e) => setEmail(e.target.value)} sx={{ mb: 2 }} autoComplete="email" />
          <TextField label="Password" type="password" fullWidth required value={password}
            onChange={(e) => setPassword(e.target.value)} sx={{ mb: 3 }} autoComplete="new-password"
            helperText="At least 12 characters" />
          <Button type="submit" variant="contained" fullWidth size="large" disabled={loading}>
            {loading ? <CircularProgress size={24} color="inherit" /> : 'Create account'}
          </Button>
        </Box>

        <Typography variant="body2" mt={3} textAlign="center">
          Already have an account? <Link component={RouterLink} to="/login">Sign in</Link>
        </Typography>
      </Paper>
    </Box>
  );
}
