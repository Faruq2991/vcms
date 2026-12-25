import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  InputAdornment,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import { api } from '../services/api';
import { useReadOnly } from '../hooks/useAuth';
import type { VehicleListItem, VehicleStatus } from '../types';

const STATUS_COLORS: Record<VehicleStatus, 'info' | 'warning' | 'error' | 'success' | 'default'> = {
  arrived: 'info',
  under_inspection: 'warning',
  customs_hold: 'error',
  cleared: 'success',
  released: 'success',
  delivered: 'default',
};

export default function VehiclesPage() {
  const readOnly = useReadOnly();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<VehicleStatus | ''>('');

  const { data, isLoading, error } = useQuery<VehicleListItem[]>({
    queryKey: ['vehicles', search, statusFilter],
    queryFn: () =>
      api.get('/vehicles', {
        params: {
          search: search || undefined,
          status: statusFilter || undefined,
        },
      }).then((r) => r.data),
  });

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h5" fontWeight={700}>Vehicles</Typography>
        {!readOnly && <Button
          variant="contained"
          startIcon={<AddIcon />}
          component={Link}
          to="/vehicles/new"
        >
          Add Vehicle
        </Button>}
      </Box>

      {/* Filters */}
      <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          placeholder="Search VIN, client, BL..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          InputProps={{
            startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment>,
          }}
          sx={{ minWidth: 220 }}
        />
        <Select
          size="small"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as VehicleStatus | '')}
          displayEmpty
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="">All statuses</MenuItem>
          <MenuItem value="arrived">Arrived</MenuItem>
          <MenuItem value="under_inspection">Under Inspection</MenuItem>
          <MenuItem value="customs_hold">Customs Hold</MenuItem>
          <MenuItem value="cleared">Cleared</MenuItem>
          <MenuItem value="released">Released</MenuItem>
          <MenuItem value="delivered">Delivered</MenuItem>
        </Select>
      </Box>

      {isLoading && <Box display="flex" justifyContent="center" mt={4}><CircularProgress /></Box>}
      {error && <Alert severity="error">Failed to load vehicles</Alert>}

      {data && (
        <TableContainer component={Paper}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>VIN</TableCell>
                <TableCell>Vehicle</TableCell>
                <TableCell>Client</TableCell>
                <TableCell>Port</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Arrival</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                    No vehicles found
                  </TableCell>
                </TableRow>
              ) : (
                data.map((v) => (
                  <TableRow
                    key={v.id}
                    hover
                    component={Link}
                    to={`/vehicles/${v.id}`}
                    sx={{ cursor: 'pointer', textDecoration: 'none', '& td': { color: 'text.primary' } }}
                  >
                    <TableCell><code>{v.vin}</code></TableCell>
                    <TableCell>{v.year} {v.make} {v.model}</TableCell>
                    <TableCell>{v.client_name}</TableCell>
                    <TableCell>{v.port}</TableCell>
                    <TableCell>
                      <Chip
                        label={v.status.replace(/_/g, ' ')}
                        color={STATUS_COLORS[v.status]}
                        size="small"
                      />
                    </TableCell>
                    <TableCell>
                      {v.arrival_date ? new Date(v.arrival_date).toLocaleDateString() : '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}
