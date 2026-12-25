import { Navigate, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  TextField,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { api } from '../services/api';
import { useReadOnly } from '../hooks/useAuth';
import { errorText } from '../components/platform/shared';
import type { Vehicle } from '../types';

interface FormData {
  vin: string;
  make: string;
  model: string;
  year: number;
  color: string;
  port: string;
  terminal: string;
  bl_number: string;
  container_number: string;
  client_name: string;
  client_phone: string;
  client_email: string;
  notes: string;
}

export default function NewVehiclePage() {
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<FormData>();

  const mutation = useMutation({
    mutationFn: (data: FormData) => api.post<Vehicle>('/vehicles', data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate(`/vehicles/${res.data.id}`);
    },
  });

  const onSubmit = (data: FormData) => {
    mutation.mutate(data);
  };

  if (readOnly) return <Navigate to="/vehicles" replace />;

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/vehicles')} sx={{ mb: 2 }}>
        Back
      </Button>
      <Typography variant="h5" fontWeight={700} mb={3}>Add Vehicle</Typography>

      {mutation.isError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {errorText(mutation.error)}
        </Alert>
      )}

      <Card>
        <CardContent>
          <Box component="form" onSubmit={handleSubmit(onSubmit)}>
            <Typography variant="subtitle1" fontWeight={600} mb={2}>Vehicle Info</Typography>
            <Grid container spacing={2} mb={3}>
              <Grid item xs={12} sm={6}>
                <TextField
                  {...register('vin', { required: true, minLength: 17, maxLength: 17 })}
                  label="VIN *"
                  fullWidth
                  error={!!errors.vin}
                  helperText={errors.vin ? '17-character VIN required' : ''}
                  inputProps={{ maxLength: 17, style: { textTransform: 'uppercase' } }}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('make', { required: true })} label="Make *" fullWidth error={!!errors.make} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('model', { required: true })} label="Model *" fullWidth error={!!errors.model} />
              </Grid>
              <Grid item xs={12} sm={3}>
                <TextField
                  {...register('year', { required: true, valueAsNumber: true, min: 1900, max: 2100 })}
                  label="Year *"
                  type="number"
                  fullWidth
                  error={!!errors.year}
                />
              </Grid>
              <Grid item xs={12} sm={3}>
                <TextField {...register('color')} label="Color" fullWidth />
              </Grid>
            </Grid>

            <Typography variant="subtitle1" fontWeight={600} mb={2}>Logistics</Typography>
            <Grid container spacing={2} mb={3}>
              <Grid item xs={12} sm={6}>
                <TextField {...register('port', { required: true })} label="Port *" fullWidth error={!!errors.port}
                  helperText="e.g. PTML, Five Star" />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('terminal')} label="Terminal" fullWidth />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('bl_number')} label="Bill of Lading #" fullWidth />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('container_number')} label="Container #" fullWidth />
              </Grid>
            </Grid>

            <Typography variant="subtitle1" fontWeight={600} mb={2}>Client</Typography>
            <Grid container spacing={2} mb={3}>
              <Grid item xs={12} sm={6}>
                <TextField {...register('client_name', { required: true })} label="Client Name *" fullWidth error={!!errors.client_name} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('client_phone')} label="Phone" fullWidth />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField {...register('client_email')} label="Email" type="email" fullWidth />
              </Grid>
            </Grid>

            <TextField {...register('notes')} label="Notes" fullWidth multiline rows={3} sx={{ mb: 3 }} />

            <Button
              type="submit"
              variant="contained"
              size="large"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? 'Saving...' : 'Save Vehicle'}
            </Button>
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
}
