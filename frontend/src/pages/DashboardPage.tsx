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
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { STAGES, STAGE_ORDER } from '../shipments';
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
              <Typography variant="h6" mb={2}>Shipments by Stage</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {STAGE_ORDER.filter((k) => data.shipments.by_stage[k]).map((k) => (
                  <Chip key={k} clickable component={Link} to={`/shipments?show=${k}`} label={`${STAGES[k].label}: ${data.shipments.by_stage[k]}`} variant="outlined" />
                ))}
                {data.shipments.stuck > 0 && <Chip clickable component={Link} to="/shipments?show=stuck" color="warning" label={`Stuck: ${data.shipments.stuck}`} />}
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
