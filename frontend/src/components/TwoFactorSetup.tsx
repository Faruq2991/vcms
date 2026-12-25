import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Alert, Box, Button, Checkbox, FormControlLabel, TextField, Typography } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import { api, tokenStorage } from '../services/api';
import { NAME } from './Brand';
import { errorText } from './platform/shared';

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${NAME} recovery codes. Each one works once.\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vcms-recovery-codes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Box>
      <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Save your recovery codes</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>If you lose your phone, one of these gets you in. Keep them somewhere other than your phone. You won't see them again.</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, p: 2, bgcolor: '#EDF1F5', borderRadius: 1, fontFamily: 'ui-monospace, monospace' }}>
        {codes.map((c) => <span key={c}>{c}</span>)}
      </Box>
      <Box sx={{ display: 'flex', gap: 1, my: 1.5 }}>
        <Button size="small" variant="outlined" onClick={download}>Download</Button>
        <Button size="small" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>Copy</Button>
      </Box>
      <FormControlLabel control={<Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} />} label="I've saved these codes" />
      <Button variant="contained" size="large" fullWidth sx={{ mt: 1 }} disabled={!saved} onClick={onDone}>Finish</Button>
    </Box>
  );
}

/** Password, then QR code and a first code from the app, then recovery codes. */
export default function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const start = useMutation({ mutationFn: () => api.post<{ secret: string; uri: string }>('/auth/two-factor/setup', { password }).then((r) => r.data) });
  const enable = useMutation({
    mutationFn: () => api.post('/auth/two-factor/enable', { code: code.replace(/\s/g, '') }).then((r) => r.data),
    onSuccess: (d) => { tokenStorage.set(d); setCodes(d.recovery_codes); },
    onError: () => setCode(''),
  });

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  if (!start.data) {
    return (
      <Box component="form" onSubmit={(e: FormEvent) => { e.preventDefault(); start.mutate(); }}>
        {start.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(start.error)}</Alert>}
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>You'll need an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.</Typography>
        <TextField required fullWidth label="Your password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" sx={{ mb: 2 }} />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={start.isPending}>Continue</Button>
      </Box>
    );
  }
  return (
    <Box component="form" onSubmit={(e: FormEvent) => { e.preventDefault(); enable.mutate(); }}>
      {enable.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(enable.error)}</Alert>}
      <Typography sx={{ fontWeight: 600 }}>1. Scan this in your authenticator app</Typography>
      <Box sx={{ my: 1.5, p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1, display: 'inline-block', bgcolor: '#fff', lineHeight: 0 }}>
        <QRCodeSVG value={start.data.uri} size={176} title="QR code for your authenticator app" />
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Can't scan it? Choose "enter a setup key" in the app and type:<br />
        <Box component="span" sx={{ fontFamily: 'ui-monospace, monospace', color: 'text.primary', overflowWrap: 'anywhere' }}>{start.data.secret.match(/.{1,4}/g)?.join(' ')}</Box>
      </Typography>
      <Typography sx={{ fontWeight: 600, mb: 1 }}>2. Enter the 6-digit code it shows</Typography>
      <TextField required fullWidth label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputProps={{ inputMode: 'numeric', maxLength: 7 }} sx={{ mb: 2 }} />
      <Button type="submit" variant="contained" size="large" fullWidth disabled={enable.isPending || code.replace(/\s/g, '').length !== 6}>Turn on two-factor login</Button>
    </Box>
  );
}
