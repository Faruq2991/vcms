import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import { api } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { NAME } from '../../components/Brand';
import { Banner } from '../../components/platform/look';
import { Panel, errorText } from '../../components/platform/shared';

const EXAMPLE = `APP_URL=https://your-domain.com
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_USER=your-username
SMTP_PASSWORD=your-password
SMTP_SECURITY=starttls
EMAIL_FROM=${NAME} <no-reply@your-domain.com>`;

export default function EmailPage() {
  const { user } = useAuth();
  const { data, error } = useQuery<{ enabled: boolean; host: string; sender: string; app_url: string }>({ queryKey: ['platform', 'email'], queryFn: () => api.get('/platform/email').then((r) => r.data) });
  const test = useMutation({ mutationFn: () => api.post('/platform/email/test') });
  if (error) return <Alert severity="error">{errorText(error)}</Alert>;
  if (!data) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  return (
    <Box>
      <Banner title="Email">{NAME} sends email to confirm addresses, reset passwords, invite team members and warn people about security changes.</Banner>
      <Box sx={{ maxWidth: 760 }}>
      <Panel title={data.enabled ? 'Email is on' : 'Email is off'} note={data.enabled ? `Sent as ${data.sender} through ${data.host}. Links open ${data.app_url}.` : 'Customers can sign up and work, but their addresses are not checked and nobody can reset a forgotten password. Turn it on before real customers join.'}>
        {test.isSuccess && <Alert severity="success" sx={{ mb: 1.5 }}>Sent to {user?.email}. If it doesn't arrive, check the spam folder and the sender address.</Alert>}
        {test.isError && <Alert severity="error" sx={{ mb: 1.5 }}>{errorText(test.error)}</Alert>}
        <Button variant="contained" disabled={!data.enabled || test.isPending} onClick={() => test.mutate()}>Send a test email to me</Button>
      </Panel>
      <Panel title={data.enabled ? 'Changing the settings' : 'How to turn it on'} note="Get these from any email provider that offers SMTP. Add them to the .env file on your server, then run: docker compose up -d">
        <Box component="pre" sx={{ m: 0, p: 2, bgcolor: '#EDF1F5', borderRadius: 1, overflowX: 'auto', fontSize: 14 }}>{EXAMPLE}</Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>Once it's on, everyone who hasn't confirmed their address is asked to, including existing customers.</Typography>
      </Panel>
      </Box>
    </Box>
  );
}
