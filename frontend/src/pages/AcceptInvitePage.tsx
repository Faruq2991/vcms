import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, Paper, TextField, Typography } from '@mui/material';
import { isAxiosError } from 'axios';
import { useAuth } from '../hooks/useAuth';

export default function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { acceptInvite } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await acceptInvite(token, fullName, password);
      navigate('/');
    } catch (err) {
      const d = isAxiosError(err) ? err.response?.data?.detail : null;
      setError(typeof d === 'string' ? d : Array.isArray(d) && d[0]?.msg ? String(d[0].msg).replace(/^Value error, /, '') : 'Could not accept the invite.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'grey.100', px: 2 }}>
      <Paper elevation={3} sx={{ p: 4, width: '100%', maxWidth: 400 }}>
        <Typography variant="h5" fontWeight={700} mb={1}>Join your team</Typography>
        <Typography variant="body2" color="text.secondary" mb={3}>Set your name and a password to get started.</Typography>
        {!token && <Alert severity="error" sx={{ mb: 2 }}>This invite link is incomplete.</Alert>}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Box component="form" onSubmit={submit}>
          <TextField label="Your full name" fullWidth required value={fullName}
            onChange={(e) => setFullName(e.target.value)} sx={{ mb: 2 }} autoComplete="name" />
          <TextField label="Password" type="password" fullWidth required value={password}
            onChange={(e) => setPassword(e.target.value)} sx={{ mb: 3 }} autoComplete="new-password"
            helperText="At least 12 characters" />
          <Button type="submit" variant="contained" fullWidth size="large" disabled={loading || !token}>
            {loading ? <CircularProgress size={24} color="inherit" /> : 'Join'}
          </Button>
        </Box>
      </Paper>
    </Box>
  );
}
