import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  MenuItem,
  Select,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { api } from '../services/api';
import { useReadOnly } from '../hooks/useAuth';
import { errorText } from '../components/platform/shared';
import type { Vehicle, VehicleStatus } from '../types';
import FinancialsTab from '../components/FinancialsTab';
import DocumentsTab from '../components/DocumentsTab';

const STATUS_LABELS: Record<VehicleStatus, string> = {
  arrived: 'Arrived',
  under_inspection: 'Under Inspection',
  customs_hold: 'Customs Hold',
  cleared: 'Cleared',
  released: 'Released',
  delivered: 'Delivered',
};

const STATUS_COLORS: Record<VehicleStatus, 'info' | 'warning' | 'error' | 'success' | 'default'> = {
  arrived: 'info',
  under_inspection: 'warning',
  customs_hold: 'error',
  cleared: 'success',
  released: 'success',
  delivered: 'default',
};

function InfoRow({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <Box sx={{ display: 'flex', py: 0.5 }}>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 150 }}>{label}</Typography>
      <Typography variant="body2">{value ?? '—'}</Typography>
    </Box>
  );
}

export default function VehicleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const readOnly = useReadOnly();
  const [tab, setTab] = useState(0);

  const { data: vehicle, isLoading, error } = useQuery<Vehicle>({
    queryKey: ['vehicle', id],
    queryFn: () => api.get(`/vehicles/${id}`).then((r) => r.data),
  });

  const statusMutation = useMutation({
    mutationFn: (status: VehicleStatus) => api.patch(`/vehicles/${id}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle', id] });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error || !vehicle) return <Alert severity="error">Vehicle not found</Alert>;

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/vehicles')} sx={{ mb: 2 }}>
        Back to Vehicles
      </Button>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3, flexWrap: 'wrap' }}>
        <Typography variant="h5" fontWeight={700}>
          {vehicle.year} {vehicle.make} {vehicle.model}
        </Typography>
        <Chip label={STATUS_LABELS[vehicle.status]} color={STATUS_COLORS[vehicle.status]} />
        {!readOnly && <Select
          size="small"
          value={vehicle.status}
          onChange={(e) => statusMutation.mutate(e.target.value as VehicleStatus)}
          disabled={statusMutation.isPending}
        >
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <MenuItem key={value} value={value}>{label}</MenuItem>
          ))}
        </Select>}
      </Box>

      {statusMutation.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorText(statusMutation.error)}</Alert>}

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label="Details" />
        <Tab label="Documents" />
        <Tab label="Financials" />
      </Tabs>

      {tab === 0 && (
        <Grid container spacing={2}>
          <Grid item xs={12} md={6}>
            <Card>
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600} mb={1}>Vehicle Info</Typography>
                <InfoRow label="VIN" value={vehicle.vin} />
                <InfoRow label="Make / Model" value={`${vehicle.make} ${vehicle.model}`} />
                <InfoRow label="Year" value={vehicle.year} />
                <InfoRow label="Color" value={vehicle.color} />
                <Divider sx={{ my: 1 }} />
                <Typography variant="subtitle1" fontWeight={600} mb={1}>Logistics</Typography>
                <InfoRow label="Port" value={vehicle.port} />
                <InfoRow label="Terminal" value={vehicle.terminal} />
                <InfoRow label="BL Number" value={vehicle.bl_number} />
                <InfoRow label="Container" value={vehicle.container_number} />
                <InfoRow label="Arrival" value={vehicle.arrival_date ? new Date(vehicle.arrival_date).toLocaleDateString() : undefined} />
                <InfoRow label="Expected Delivery" value={vehicle.expected_delivery ? new Date(vehicle.expected_delivery).toLocaleDateString() : undefined} />
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} md={6}>
            <Card>
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600} mb={1}>Client</Typography>
                <InfoRow label="Name" value={vehicle.client_name} />
                <InfoRow label="Phone" value={vehicle.client_phone} />
                <InfoRow label="Email" value={vehicle.client_email} />
                {vehicle.notes && (
                  <>
                    <Divider sx={{ my: 1 }} />
                    <Typography variant="subtitle2" color="text.secondary">Notes</Typography>
                    <Typography variant="body2" mt={0.5}>{vehicle.notes}</Typography>
                  </>
                )}
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}

      {tab === 1 && <DocumentsTab vehicleId={vehicle.id} />}
      {tab === 2 && <FinancialsTab vehicleId={vehicle.id} />}
    </Box>
  );
}
