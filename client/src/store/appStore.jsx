import React, { useCallback, useEffect, useState } from 'react';
import {
  StoreContext,
  dateKey,
  isWeekendDate,
} from '../utils/formatters';
import {
  attendanceService,
  auditService,
  authService,
  dashboardService,
  employeeService,
  journalService,
  talentService,
  tenantService,
} from '../services/api';

import {
  extractErr,
  normalizeAttendance,
  normalizeAudit,
  normalizeJournal,
  normalizeTenant,
  normalizeUser,
} from '../utils/normalizers';

export function AppStoreProvider({ children }) {
  const [now, setNow] = useState(() => new Date());
  const [tenants, setTenants] = useState([]);
  const [users, setUsers] = useState([]);
  const [attendances, setAttendances] = useState([]);
  const [journals, setJournals] = useState([]);
  const [consents, setConsents] = useState([]);
  const [audit, setAudit] = useState([]);
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState('');

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const clearStore = useCallback(() => {
    setTenants([]);
    setUsers([]);
    setAttendances([]);
    setJournals([]);
    setConsents([]);
    setAudit([]);
    setDashboardSummary(null);
    setApiError('');
  }, []);

  const syncSession = useCallback(async (session) => {
    if (!session) {
      clearStore();
      return;
    }
    setLoading(true);
    setApiError('');
    try {
      if (session.role === 'super') {
        const [tenRes, empRes, attRes, audRes, dashRes] = await Promise.allSettled([
          tenantService.getSuperTenants({ page: 1, limit: 100 }),
          employeeService.getEmployees({ page: 1, limit: 100 }),
          attendanceService.getAttendances({ page: 1, limit: 100 }),
          auditService.getAuditLogs({ page: 1, limit: 50 }),
          dashboardService.getSummary(),
        ]);
        if (tenRes.status === 'fulfilled') {
          setTenants((tenRes.value?.data || []).map(normalizeTenant).filter(Boolean));
        }
        if (empRes.status === 'fulfilled') {
          setUsers((empRes.value?.data || []).map(normalizeUser).filter(Boolean));
        }
        if (attRes.status === 'fulfilled') {
          setAttendances((attRes.value?.data || []).map(normalizeAttendance).filter(Boolean));
        }
        if (audRes.status === 'fulfilled') {
          setAudit((audRes.value?.data || []).map(normalizeAudit).filter(Boolean));
        }
        if (dashRes.status === 'fulfilled') {
          setDashboardSummary(dashRes.value?.data || null);
        }
      } else if (session.role === 'admin') {
        const [setRes, empRes, attRes, jrnRes, audRes, dashRes] = await Promise.allSettled([
          tenantService.getSettings(),
          employeeService.getEmployees({ page: 1, limit: 100 }),
          attendanceService.getAttendances({ page: 1, limit: 100 }),
          journalService.getJournals({ page: 1, limit: 100 }),
          auditService.getAuditLogs({ page: 1, limit: 50 }),
          dashboardService.getSummary(),
        ]);
        if (setRes.status === 'fulfilled' && setRes.value?.data) {
          setTenants([normalizeTenant(setRes.value.data)]);
        }
        if (empRes.status === 'fulfilled') {
          setUsers((empRes.value?.data || []).map(normalizeUser).filter(Boolean));
        }
        if (attRes.status === 'fulfilled') {
          setAttendances((attRes.value?.data || []).map(normalizeAttendance).filter(Boolean));
        }
        if (jrnRes.status === 'fulfilled') {
          setJournals((jrnRes.value?.data || []).map(normalizeJournal).filter(Boolean));
        }
        if (audRes.status === 'fulfilled') {
          setAudit((audRes.value?.data || []).map(normalizeAudit).filter(Boolean));
        }
        if (dashRes.status === 'fulfilled') {
          setDashboardSummary(dashRes.value?.data || null);
        }
      } else {
        const [profRes, setRes, attRes, jrnRes, conRes, dashRes] = await Promise.allSettled([
          authService.getProfile(),
          tenantService.getSettings(),
          attendanceService.getAttendances({ page: 1, limit: 100 }),
          journalService.getJournals({ page: 1, limit: 100 }),
          talentService.getMyConsents(),
          dashboardService.getSummary(),
        ]);
        if (profRes.status === 'fulfilled' && profRes.value?.data) {
          setUsers([normalizeUser(profRes.value.data)]);
        }
        if (setRes.status === 'fulfilled' && setRes.value?.data) {
          setTenants([normalizeTenant(setRes.value.data)]);
        }
        if (attRes.status === 'fulfilled') {
          setAttendances((attRes.value?.data || []).map(normalizeAttendance).filter(Boolean));
        }
        if (jrnRes.status === 'fulfilled') {
          setJournals((jrnRes.value?.data || []).map(normalizeJournal).filter(Boolean));
        }
        if (conRes.status === 'fulfilled') {
          setConsents(conRes.value?.data || []);
        }
        if (dashRes.status === 'fulfilled') {
          setDashboardSummary(dashRes.value?.data || null);
        }
      }
    } catch (err) {
      setApiError(extractErr(err, 'Gagal memuat data dari server API.'));
    } finally {
      setLoading(false);
    }
  }, [clearStore]);

  const changePassword = async (userId, nextPassword, oldPassword = '') => {
    try {
      await authService.changePassword({
        oldPassword,
        newPassword: nextPassword,
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId ? { ...u, mustChangePassword: false } : u
        )
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal mengubah kata sandi.') };
    }
  };

  const respondConsent = async (consentId, approved) => {
    const res = await talentService.respondConsent(consentId, approved);
    setConsents((prev) =>
      prev.map((c) =>
        c.id === consentId
          ? {
              ...c,
              status: approved ? 'APPROVED' : 'REJECTED',
              decidedAt: new Date().toISOString(),
            }
          : c
      )
    );
    return res;
  };

  const reviewJournal = async (journalId, decision, note = '') => {
    const res = await journalService.reviewJournal(journalId, { decision, note });
    setJournals((prev) =>
      prev.map((j) =>
        j.id === journalId
          ? {
              ...j,
              review: decision,
              note: note.trim() || j.note,
              reviewedAt: res?.data?.reviewed_at || new Date().toISOString(),
            }
          : j
      )
    );
    return { ok: true, data: res?.data };
  };

  const bulkApproveJournals = async (journalIds) => {
    const res = await journalService.bulkApproveJournals(journalIds, 'APPROVED');
    const idSet = new Set(journalIds);
    setJournals((prev) =>
      prev.map((j) =>
        idSet.has(j.id)
          ? { ...j, review: 'disetujui', reviewedAt: new Date().toISOString() }
          : j
      )
    );
    return { ok: true, data: res?.data };
  };

  const createEmployee = async (_tenantId, { nik, fullName, position }) => {
    const cleanNik = String(nik || '').trim();
    const cleanName = String(fullName || '').trim();
    const cleanPos = String(position || '').trim() || 'Staf Operasional';

    if (!/^\d{16}$/.test(cleanNik)) {
      return { ok: false, error: 'NIK harus terdiri dari tepat 16 digit angka.' };
    }
    if (cleanName.length < 3) {
      return { ok: false, error: 'Nama lengkap minimal 3 karakter.' };
    }

    try {
      const res = await employeeService.createEmployee({
        nik: cleanNik,
        fullName: cleanName,
        position: cleanPos,
      });
      const created = normalizeUser(res?.data);
      const userWithTemp = {
        ...created,
        password: res?.data?.temporary_password || '',
      };
      setUsers((prev) => [created, ...prev]);
      return { ok: true, user: userWithTemp };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal menambahkan karyawan.') };
    }
  };

  const updateEmployee = async (userId, { nik, fullName, position, department }) => {
    try {
      const res = await employeeService.updateEmployee(userId, {
        nik,
        fullName,
        position,
        department,
      });
      const updated = normalizeUser(res?.data);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, ...updated } : u))
      );
      return { ok: true, user: updated };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal memperbarui data karyawan.') };
    }
  };

  const deleteEmployee = async (userId) => {
    try {
      await employeeService.deleteEmployee(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal menghapus karyawan.') };
    }
  };

  const resetPassword = async (userId) => {
    const res = await employeeService.resetPassword(userId);
    const tempPassword = res?.data?.temporary_password || '';
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId ? { ...u, mustChangePassword: true } : u
      )
    );
    return tempPassword;
  };

  const setUserActive = async (userId, active) => {
    const res = await employeeService.setUserActive(userId, active);
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              active,
              leftAt: res?.data?.left_at
                ? String(res.data.left_at).slice(0, 10)
                : active
                  ? undefined
                  : dateKey(now),
            }
          : u
      )
    );
    return { ok: true };
  };

  const updateTenant = async (tenantId, patch) => {
    if (patch.suspended !== undefined && Object.keys(patch).length === 1) {
      const res = await tenantService.setSuperTenantStatus(tenantId, patch.suspended);
      const updated = normalizeTenant(res?.data);
      if (updated) {
        setTenants((prev) => prev.map((t) => (t.id === tenantId ? updated : t)));
      }
      return { ok: true, data: updated };
    }

    const current = tenants.find((t) => t.id === tenantId);
    const res = await tenantService.updateSettings({
      companyName: patch.name || current?.name,
      address: patch.office?.address ?? current?.office?.address,
      lat: patch.office?.lat ?? current?.office?.lat,
      lng: patch.office?.lng ?? current?.office?.lng,
      radius: patch.office?.radius ?? current?.office?.radius,
      workStart: patch.workStart ?? current?.workStart,
      workEnd: patch.workEnd ?? current?.workEnd,
      graceMin: patch.graceMin ?? current?.graceMin,
    });
    const updated = normalizeTenant(res?.data);
    if (updated) {
      setTenants((prev) => prev.map((t) => (t.id === tenantId ? updated : t)));
    }
    return { ok: true, data: updated };
  };

  const extendLicense = async (tenantId, months = 12) => {
    const res = await tenantService.extendLicense(tenantId, months);
    const updated = normalizeTenant(res?.data);
    if (updated) {
      setTenants((prev) => prev.map((t) => (t.id === tenantId ? updated : t)));
    }
    return { ok: true, data: updated };
  };

  const createTenant = async ({
    name,
    code,
    maxUsers,
    activeUntil,
    adminName,
    adminNik,
  }) => {
    try {
      const res = await tenantService.createSuperTenant({
        company_name: String(name || '').trim(),
        company_code: String(code || '').trim().toUpperCase(),
        max_users: Number(maxUsers) || 20,
        active_until: activeUntil,
        admin_name: String(adminName || '').trim(),
        admin_nik: String(adminNik || '').replace(/\D/g, ''),
      });
      const created = normalizeTenant(res?.data?.tenant || res?.data);
      if (created) {
        setTenants((prev) => [created, ...prev]);
      }
      return {
        ok: true,
        tenant: created,
        adminPassword: res?.data?.admin_password || res?.data?.temporary_password || '',
      };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal membuat tenant baru.') };
    }
  };

  const talentLookup = async (_requesterTenantId, nik) => {
    try {
      const res = await talentService.searchByNik(nik);
      return res?.data || { found: false };
    } catch {
      return { found: false };
    }
  };

  const requestConsent = async (_requesterTenantId, userId) => {
    try {
      const res = await talentService.requestConsent(userId);
      if (res?.data) {
        setConsents((prev) => [res.data, ...prev]);
      }
      return { ok: true, data: res?.data };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal mengirim permintaan izin.') };
    }
  };

  const talentReport = async (_requesterTenantId, userId) => {
    try {
      const res = await talentService.getPortfolio(userId);
      return res?.data || null;
    } catch {
      return null;
    }
  };

  const readLocation = async () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new Error('Browser perangkat ini tidak mendukung Web Geolocation API.');
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.max(1, Math.round(pos.coords.accuracy || 15)),
            apiStatus: 'granted',
            mocked: false,
            source: 'navigator.geolocation',
          }),
        (err) =>
          reject(
            new Error(
              err?.code === 1
                ? 'Izin lokasi GPS ditolak di browser. Aktifkan izin lokasi untuk situs ini.'
                : 'Gagal membaca sinyal GPS perangkat. Pastikan layanan lokasi aktif.'
            )
          ),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  };

  const todayKey = dateKey(now);

  const canCheckIn = (userId) => {
    const tenant = tenants[0];
    if (!tenant) return { ok: false, reason: 'Data kantor tenant belum dimuat.' };
    if (isWeekendDate(now)) {
      return { ok: false, reason: 'Hari ini adalah hari libur akhir pekan.' };
    }
    const existing = attendances.find(
      (a) => a.userId === userId && a.date === todayKey
    );
    if (existing) {
      return {
        ok: false,
        reason: 'Anda sudah melakukan presensi masuk hari ini.',
      };
    }
    return { ok: true, reason: 'Presensi masuk tersedia.' };
  };

  const canCheckOut = (userId) => {
    const tenant = tenants[0];
    if (!tenant) {
      return { ok: false, code: 'NO_TENANT', reason: 'Data tenant belum dimuat.' };
    }
    const todayAtt = attendances.find(
      (a) => a.userId === userId && a.date === todayKey
    );
    if (!todayAtt) {
      return {
        ok: false,
        code: 'NOT_CHECKED_IN',
        reason: 'Anda belum melakukan presensi masuk hari ini.',
      };
    }
    if (todayAtt.checkOut) {
      return {
        ok: false,
        code: 'ALREADY_CHECKED_OUT',
        reason: 'Anda sudah melakukan presensi pulang hari ini.',
      };
    }
    const [endH, endM] = tenant.workEnd.split(':').map(Number);
    const curMinutes = now.getHours() * 60 + now.getMinutes();
    const endMinutes = endH * 60 + endM;
    const hasTodayJournal = journals.some((j) => j.attendanceId === todayAtt.id);
    if (curMinutes < endMinutes) {
      return {
        ok: false,
        code: 'BEFORE_WORK_END',
        hasTodayJournal,
        isPastWorkEnd: false,
        reason: `Check-out dibuka setelah jam kerja berakhir pukul ${tenant.workEnd}.`,
      };
    }
    return {
      ok: true,
      code: hasTodayJournal ? 'OK' : 'NEED_JOURNAL_WARNING',
      hasTodayJournal,
      isPastWorkEnd: true,
      reason: 'Jam kerja selesai. Anda bisa presensi pulang sekarang.',
    };
  };

  const checkIn = async (_userId, payload) => {
    const res = await attendanceService.checkIn(payload);
    const rec = normalizeAttendance(res?.data);
    if (rec) {
      setAttendances((prev) => [rec, ...prev]);
    }
    return rec;
  };

  const checkOut = async (userId, payload = {}) => {
    const todayAtt = attendances.find(
      (a) => a.userId === userId && a.date === todayKey
    );
    const res = await attendanceService.checkOut({
      attendanceId: payload.attendanceId || todayAtt?.id,
      ...payload,
    });
    const updated = normalizeAttendance(res?.data);
    if (updated) {
      setAttendances((prev) =>
        prev.map((a) => (a.id === updated.id ? { ...a, ...updated } : a))
      );
    }
    return updated;
  };

  const deleteAttendance = async (attendanceId) => {
    try {
      await attendanceService.deleteAttendance(attendanceId);
      setAttendances((prev) => prev.filter((a) => a.id !== attendanceId));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal menghapus presensi.') };
    }
  };

  const addJournal = async (_userId, attendanceId, payload) => {
    if (!payload.title?.trim() || !payload.description?.trim()) {
      return {
        ok: false,
        error: 'Judul tugas dan uraian capaian wajib diisi.',
      };
    }
    if (!(payload.minutes > 0)) {
      return {
        ok: false,
        error: 'Estimasi waktu harus lebih dari 0 menit.',
      };
    }
    try {
      const res = await journalService.createJournal({
        attendanceId,
        title: payload.title.trim(),
        description: payload.description.trim(),
        minutes: payload.minutes,
        status: payload.status || 'selesai',
      });
      const created = normalizeJournal(res?.data);
      if (created) {
        setJournals((prev) => [created, ...prev]);
      }
      return { ok: true, data: created };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal mengirim jurnal kerja.') };
    }
  };

  const reviseJournal = async (journalId, patch) => {
    try {
      const res = await journalService.updateJournal(journalId, patch);
      const updated = normalizeJournal(res?.data);
      setJournals((prev) =>
        prev.map((j) =>
          j.id === journalId ? { ...j, ...updated, review: 'menunggu' } : j
        )
      );
      return { ok: true, data: updated };
    } catch (err) {
      return { ok: false, error: extractErr(err, 'Gagal memperbarui jurnal kerja.') };
    }
  };

  const value = {
    now,
    simulated: false,
    clockMode: 'realtime',
    cycleClockMode: () => {},
    loading,
    apiError,
    dashboardSummary,
    syncSession,
    clearStore,
    tenants,
    users,
    attendances,
    journals,
    consents,
    audit,
    readLocation,
    canCheckIn,
    canCheckOut,
    checkIn,
    checkOut,
    deleteAttendance,
    addJournal,
    reviseJournal,
    changePassword,
    respondConsent,
    reviewJournal,
    bulkApproveJournals,
    createEmployee,
    updateEmployee,
    deleteEmployee,
    resetPassword,
    setUserActive,
    updateTenant,
    extendLicense,
    createTenant,
    talentLookup,
    requestConsent,
    talentReport,
  };

  return (
    <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
  );
}
