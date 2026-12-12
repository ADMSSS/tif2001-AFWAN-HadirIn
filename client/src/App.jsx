import React, { useEffect, useState } from 'react';
import AuthPage from './pages/AuthPage';
import Shell from './components/Shell';
import ForcePassword from './components/ForcePassword';
import EmployeeDashboard from './pages/employee/EmployeeDashboard';
import EmployeePresensi from './pages/employee/EmployeePresensi';
import EmployeeJurnal from './pages/employee/EmployeeJurnal';
import EmployeeProfil from './pages/employee/EmployeeProfil';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminKaryawan from './pages/admin/AdminKaryawan';
import AdminRekap from './pages/admin/AdminRekap';
import AdminJurnal from './pages/admin/AdminJurnal';
import AdminTalenta from './pages/admin/AdminTalenta';
import AdminPengaturan from './pages/admin/AdminPengaturan';
import SuperDashboard from './pages/super/SuperDashboard';
import SuperTenant from './pages/super/SuperTenant';
import { AppStoreProvider } from './store/appStore';
import { useStore } from './utils/formatters';

function normalizeSessionRole(rawRole) {
  const upper = String(rawRole || '').toUpperCase();
  if (upper === 'SUPER_ADMIN' || upper === 'SUPER') return 'super';
  if (upper === 'COMPANY_ADMIN' || upper === 'ADMIN' || upper === 'HRD') return 'admin';
  return 'karyawan';
}

function loadInitialSession() {
  try {
    const token =
      localStorage.getItem('token') || localStorage.getItem('hadirin_token');
    const raw = localStorage.getItem('user');
    if (!token || !raw) return null;

    const saved = JSON.parse(raw);
    const fullName = saved.full_name || saved.fullName || saved.name;
    if (!fullName || !saved.id) return null;

    const resolvedRole = normalizeSessionRole(saved.role);
    return {
      role: resolvedRole,
      tenantId:
        resolvedRole === 'super'
          ? undefined
          : saved.tenant_id || saved.tenantId || undefined,
      userId: saved.id || saved.userId,
      name: fullName,
      nik: saved.nik || '',
      position:
        saved.position ||
        (resolvedRole === 'super'
          ? 'Super Admin'
          : resolvedRole === 'admin'
            ? 'Admin Perusahaan'
            : 'Karyawan'),
    };
  } catch {
    return null;
  }
}

function AppContent() {
  const { syncSession, clearStore, apiError, loading } = useStore();
  const [session, setSession] = useState(loadInitialSession);
  const [page, setPage] = useState('dasbor');

  useEffect(() => {
    syncSession(session);
  }, [session, syncSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearStore();
      setSession(null);
      setPage('dasbor');
    };
    window.addEventListener('hadirin:unauthorized', onUnauthorized);
    return () =>
      window.removeEventListener('hadirin:unauthorized', onUnauthorized);
  }, [clearStore]);

  const handleAuth = (authData) => {
    const resolvedRole = normalizeSessionRole(authData?.role);
    const nextSession = {
      role: resolvedRole,
      tenantId:
        resolvedRole === 'super' ? undefined : authData?.tenantId || undefined,
      userId: authData?.userId,
      name: authData?.name || authData?.username || 'Pengguna',
      nik: authData?.nik || '',
      position:
        authData?.position ||
        (resolvedRole === 'super'
          ? 'Super Admin'
          : resolvedRole === 'admin'
            ? 'Admin Perusahaan'
            : 'Karyawan'),
    };

    localStorage.setItem('user', JSON.stringify({ ...nextSession, id: nextSession.userId }));
    setSession(nextSession);
    setPage('dasbor');
  };

  const handleLogout = () => {
    localStorage.removeItem('hadirin_token');
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    clearStore();
    setSession(null);
    setPage('dasbor');
  };

  if (!session) {
    return <AuthPage onAuth={handleAuth} />;
  }

  return (
    <Shell
      session={session}
      page={page}
      onNavigate={setPage}
      onLogout={handleLogout}
    >
      {apiError && (
        <div
          role="alert"
          className="mb-4 border-2 border-foreground bg-destructive text-destructive-foreground rounded-md px-4 py-2.5 text-sm font-bold"
        >
          Koneksi API terganggu: {apiError}
        </div>
      )}
      {loading && (
        <div className="mb-4 border-2 border-foreground bg-accent/40 rounded-md px-4 py-2 font-mono text-xs uppercase tracking-widest">
          Menyinkronkan data dari server cloud...
        </div>
      )}
      {session.role === 'super' ? (
        <>
          {page === 'dasbor' && <SuperDashboard onNavigate={setPage} />}
          {page === 'tenant' && <SuperTenant />}
        </>
      ) : session.role === 'admin' ? (
        <>
          {page === 'dasbor' && (
            <AdminDashboard session={session} onNavigate={setPage} />
          )}
          {page === 'karyawan' && <AdminKaryawan session={session} />}
          {page === 'rekap' && <AdminRekap session={session} />}
          {page === 'jurnal' && <AdminJurnal session={session} />}
          {page === 'talenta' && <AdminTalenta session={session} />}
          {page === 'pengaturan' && <AdminPengaturan session={session} />}
        </>
      ) : (
        <>
          {page === 'dasbor' && (
            <EmployeeDashboard session={session} onNavigate={setPage} />
          )}
          {page === 'jurnal' && (
            <EmployeeJurnal session={session} onNavigate={setPage} />
          )}
          {page === 'presensi' && (
            <EmployeePresensi session={session} onNavigate={setPage} />
          )}
          {page === 'profil' && <EmployeeProfil session={session} />}
        </>
      )}
      <ForcePassword session={session} />
    </Shell>
  );
}

export default function App() {
  return (
    <AppStoreProvider>
      <AppContent />
    </AppStoreProvider>
  );
}
