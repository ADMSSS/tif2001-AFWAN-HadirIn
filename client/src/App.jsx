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

  const allowedPages =
    session.role === 'super'
      ? ['dasbor', 'tenant']
      : session.role === 'admin'
        ? ['dasbor', 'karyawan', 'rekap', 'jurnal', 'talenta', 'pengaturan']
        : ['dasbor', 'jurnal', 'presensi', 'profil'];
  const activePage = allowedPages.includes(page) ? page : 'dasbor';

  return (
    <Shell
      session={session}
      page={activePage}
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
      {page !== activePage && (
        <div
          role="status"
          className="mb-4 border-2 border-foreground bg-secondary rounded-md px-4 py-2 text-xs font-mono"
        >
          Rute tidak tersedia untuk peran {session.role}; dialihkan ke dasbor.
        </div>
      )}
      {session.role === 'super' ? (
        <>
          {activePage === 'dasbor' && <SuperDashboard onNavigate={setPage} />}
          {activePage === 'tenant' && <SuperTenant />}
        </>
      ) : session.role === 'admin' ? (
        <>
          {activePage === 'dasbor' && (
            <AdminDashboard session={session} onNavigate={setPage} />
          )}
          {activePage === 'karyawan' && <AdminKaryawan session={session} />}
          {activePage === 'rekap' && <AdminRekap session={session} />}
          {activePage === 'jurnal' && <AdminJurnal session={session} />}
          {activePage === 'talenta' && <AdminTalenta session={session} />}
          {activePage === 'pengaturan' && <AdminPengaturan session={session} />}
        </>
      ) : (
        <>
          {activePage === 'dasbor' && (
            <EmployeeDashboard session={session} onNavigate={setPage} />
          )}
          {activePage === 'jurnal' && (
            <EmployeeJurnal session={session} onNavigate={setPage} />
          )}
          {activePage === 'presensi' && (
            <EmployeePresensi session={session} onNavigate={setPage} />
          )}
          {activePage === 'profil' && <EmployeeProfil session={session} />}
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
