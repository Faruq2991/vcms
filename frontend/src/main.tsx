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
import ShipmentsPage from './pages/ShipmentsPage';
import ShipmentDetailPage from './pages/ShipmentDetailPage';
import ShipmentFormPage from './pages/ShipmentFormPage';
import TeamPage from './pages/TeamPage';
import SignupPage from './pages/SignupPage';
import AcceptInvitePage from './pages/AcceptInvitePage';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './pages/PasswordResetPages';
import AccountPage from './pages/AccountPage';
import EmailPage from './pages/platform/EmailPage';
import AccountGate from './components/AccountGate';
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
  return <AccountGate>{children}</AccountGate>;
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
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route
                element={
                  <ProtectedRoute>
                    <Layout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Home />} />
                <Route path="account" element={<AccountPage />} />
                <Route element={<Only roles={['owner', 'manager', 'staff']} />}>
                  <Route path="shipments" element={<ShipmentsPage />} />
                  <Route path="shipments/new" element={<ShipmentFormPage />} />
                  <Route path="shipments/:id" element={<ShipmentDetailPage />} />
                  <Route path="shipments/:id/edit" element={<ShipmentFormPage />} />
                </Route>
                <Route element={<Only roles={['owner']} />}>
                  <Route path="team" element={<TeamPage />} />
                  <Route path="billing" element={<BillingPage />} />
                </Route>
                <Route element={<Only roles={['platform_admin']} />}>
                  <Route path="organisations" element={<OrganisationsPage />} />
                  <Route path="organisations/:id" element={<OrganisationDetailPage />} />
                  <Route path="plans" element={<PlansPage />} />
                  <Route path="email" element={<EmailPage />} />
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
