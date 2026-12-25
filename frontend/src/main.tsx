import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';

import { AuthProvider } from './components/AuthProvider';
import { useAuth } from './hooks/useAuth';
import type { UserRole } from './types';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import VehiclesPage from './pages/VehiclesPage';
import VehicleDetailPage from './pages/VehicleDetailPage';
import NewVehiclePage from './pages/NewVehiclePage';
import TeamPage from './pages/TeamPage';
import SignupPage from './pages/SignupPage';
import AcceptInvitePage from './pages/AcceptInvitePage';
import BillingPage from './pages/BillingPage';
import OverviewPage from './pages/platform/OverviewPage';
import OrganisationsPage from './pages/platform/OrganisationsPage';
import OrganisationDetailPage from './pages/platform/OrganisationDetailPage';
import PlansPage from './pages/platform/PlansPage';
import GuidePage from './pages/platform/GuidePage';
import { theme } from './theme';
import '@fontsource-variable/archivo';
import CircularProgress from '@mui/material/CircularProgress';
import Box from '@mui/material/Box';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="100vh">
        <CircularProgress />
      </Box>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Home() {
  const { user } = useAuth();
  return user?.role === 'platform_admin' ? <OverviewPage /> : <DashboardPage />;
}

/** Shows its child routes only to the given roles; everyone else goes home. */
function Only({ roles }: { roles: UserRole[] }) {
  const { user } = useAuth();
  return user && roles.includes(user.role) ? <Outlet /> : <Navigate to="/" replace />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />
              <Route
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Home />} />
                <Route element={<Only roles={['owner', 'manager', 'staff']} />}>
                  <Route path="vehicles" element={<VehiclesPage />} />
                  <Route path="vehicles/new" element={<NewVehiclePage />} />
                  <Route path="vehicles/:id" element={<VehicleDetailPage />} />
                </Route>
                <Route element={<Only roles={['owner']} />}>
                  <Route path="team" element={<TeamPage />} />
                  <Route path="billing" element={<BillingPage />} />
                </Route>
                <Route element={<Only roles={['platform_admin']} />}>
                  <Route path="organisations" element={<OrganisationsPage />} />
                  <Route path="organisations/:id" element={<OrganisationDetailPage />} />
                  <Route path="plans" element={<PlansPage />} />
                  <Route path="guide" element={<GuidePage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
