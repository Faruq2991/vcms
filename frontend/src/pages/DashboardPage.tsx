import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import AttachMoneyIcon from '@mui/icons-material/AttachMoney';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { api } from '../services/api';
import type { DashboardData } from '../types';
import { formatDistanceToNow } from 'date-fns';

function KpiCard({ title, value, subtitle, icon, color }: {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="body2" color="text.secondary">{title}</Typography>
          <Box sx={{ color }}>{icon}</Box>
        </Box>
        <Typography variant="h4" fontWeight={700}>{value}</Typography>
        {subtitle && (
          <Typography variant="body2" color="text.secondary" mt={0.5}>{subtitle}</Typography>
        )}
      </CardContent>
    </Card>
  );
}

function fmt(amount: number) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount);
}

export default function DashboardPage() {
  const { data, isLoading, error } = useQuery<DashboardData>({
    queryKey: ['dashboard'],
    queryFn: () => api.get('/dashboard').then((r) => r.data),
    refetchInterval: 60_000,
  });

  if (isLoading) return <Box display="flex" justifyContent="center" mt={8}><CircularProgress /></Box>;
  if (error) return <Alert severity="error">Failed to load dashboard</Alert>;
  if (!data) return null;

  const statusColors: Record<string, string> = {
    arrived: 'info',
    under_inspection: 'warning',
    customs_hold: 'error',
    cleared: 'success',
    released: 'success',
    delivered: 'default',
  };

  return (
    <Box>
      <Typography variant="h5" fontWeight={700} mb={3}>Dashboard</Typography>

      {/* KPI Cards */}
      <Grid container spacing={2} mb={3}>
        <Grid item xs={12} sm={6} md={3}>
          <KpiCard
            title="Total Shipments"
            value={data.shipments.total}
            subtitle={`${data.shipments.active} active`}
            icon={<DirectionsCarIcon />}
            color="primary.main"
          />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <KpiCard
            title="Total Billed"
            value={fmt(data.financials.total_billed)}
            icon={<AttachMoneyIcon />}
            color="success.main"
          />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <KpiCard
            title="Total Paid"
            value={fmt(data.financials.total_paid)}
            icon={<AttachMoneyIcon />}
            color="info.main"
          />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <KpiCard
            title="Outstanding"
            value={fmt(data.financials.outstanding)}
            icon={<WarningAmberIcon />}
            color={data.financials.outstanding > 0 ? 'warning.main' : 'success.main'}
          />
        </Grid>
      </Grid>

      <Grid container spacing={2}>
        {/* Status breakdown */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" mb={2}>Shipments by Status</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {Object.entries(data.shipments.by_status).map(([status, count]) => (
                  <Chip
                    key={status}
                    label={`${status.replace(/_/g, ' ')}: ${count}`}
                    color={(statusColors[status] as 'info' | 'warning' | 'error' | 'success' | 'default') || 'default'}
                    variant="outlined"
                  />
                ))}
              </Box>
            </CardContent>
          </Card>
        </Grid>

        {/* Recent activity */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" mb={1}>Recent Activity</Typography>
              {data.recent_activity.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No activity yet</Typography>
              ) : (
                <List dense disablePadding>
                  {data.recent_activity.map((item) => (
                    <ListItem key={item.id} disableGutters>
                      <ListItemText
                        primary={item.action.replace(/\./g, ' → ')}
                        secondary={formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
                      />
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
}
