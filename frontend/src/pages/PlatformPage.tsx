import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Card, CardContent, Chip, CircularProgress, Typography } from '@mui/material';
import { api } from '../services/api';
import type { Organisation } from '../types';

export default function PlatformPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<Organisation[]>({
    queryKey: ['platform-orgs'],
    queryFn: () => api.get('/platform/organisations').then((r) => r.data),
  });
  const toggle = useMutation({
    mutationFn: (o: Organisation) => api.patch(`/platform/organisations/${o.id}`, { is_active: !o.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform-orgs'] }),
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  return (
    <Box>
      <Typography variant="h5" fontWeight={700} mb={3}>Organisations</Typography>
      {data?.map((o) => (
        <Card key={o.id} sx={{ mb: 1 }}>
          <CardContent sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: '12px !important' }}>
            <Box>
              <Typography fontWeight={600}>{o.name}</Typography>
              <Typography variant="caption" color="text.secondary">
                {o.account_type} · {o.plan} · {o.seat_limit} seat(s)
              </Typography>
            </Box>
            <Chip clickable size="small" label={o.is_active ? 'Active' : 'Suspended'}
              color={o.is_active ? 'success' : 'error'} onClick={() => toggle.mutate(o)} />
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}
