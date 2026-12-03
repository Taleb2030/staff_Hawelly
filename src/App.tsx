import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { Layout } from './components/Layout';
import { Loading, Notice } from './components/ui';
import { missingConfig } from './lib/supabase';
import { BannedPage } from './pages/BannedPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { LoginPage } from './pages/LoginPage';
import { LogsPage } from './pages/LogsPage';
import { MembersPage } from './pages/MembersPage';
import { OverviewPage } from './pages/OverviewPage';
import { ReportDetailPage } from './pages/ReportDetailPage';
import { ReportsPage } from './pages/ReportsPage';
import { UserDetailPage } from './pages/UserDetailPage';
import { UsersPage } from './pages/UsersPage';
import { VerificationDetailPage } from './pages/VerificationDetailPage';
import { VerificationsPage } from './pages/VerificationsPage';

function SupervisorOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  if (state.status !== 'ready' || state.staff.role !== 'supervisor') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Gate() {
  const { state } = useAuth();
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'signedOut') {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  if (state.staff.must_change_password) return <ChangePasswordPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<OverviewPage />} />
        <Route path="verifications" element={<VerificationsPage />} />
        <Route path="verifications/:id" element={<VerificationDetailPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="reports/:id" element={<ReportDetailPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="users/:id" element={<UserDetailPage />} />
        <Route path="banned" element={<BannedPage />} />
        <Route path="logs/mine" element={<LogsPage key="mine" scope="mine" />} />
        <Route path="logs/all" element={<SupervisorOnly><LogsPage key="all" scope="all" /></SupervisorOnly>} />
        <Route path="members" element={<SupervisorOnly><MembersPage /></SupervisorOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  const { t } = useTranslation();
  if (missingConfig) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Notice tone="danger">{t('app.configMissing')}</Notice>
      </div>
    );
  }
  return (
    <BrowserRouter>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </BrowserRouter>
  );
}
