import { dateKey } from './formatters';

export function extractErr(err, fallback = 'Permintaan ke server API gagal.') {
  return (
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    fallback
  );
}

export function normalizeRole(role) {
  const r = String(role || '').toUpperCase();
  if (r === 'SUPER_ADMIN' || r === 'SUPER') return 'super';
  if (r === 'COMPANY_ADMIN' || r === 'ADMIN' || r === 'HRD') return 'admin';
  return 'karyawan';
}

export function normalizeReview(status) {
  const s = String(status || 'PENDING').toUpperCase();
  if (s === 'APPROVED' || s === 'DISETUJUI') return 'disetujui';
  if (s === 'REJECTED' || s === 'DITOLAK') return 'ditolak';
  return 'menunggu';
}

export function normalizeTenant(t) {
  if (!t) return null;
  const rawStart = String(t.work_start || t.workStart || '08:00').slice(0, 5);
  const rawEnd = String(t.work_end || t.workEnd || '17:00').slice(0, 5);
  return {
    id: t.id,
    code: t.company_code || t.code || '—',
    name: t.company_name || t.name || 'Perusahaan',
    licenseKey: t.license_key || t.licenseKey || '',
    maxUsers: Number(t.max_users ?? t.maxUsers ?? 50),
    createdAt: String(t.created_at || t.createdAt || '').slice(0, 10),
    activeUntil: String(t.active_until || t.activeUntil || '').slice(0, 10),
    suspended: Boolean(t.suspended),
    workStart: rawStart,
    workEnd: rawEnd,
    graceMin: Number(t.grace_min ?? t.graceMin ?? 10),
    office: {
      address: t.address || t.office?.address || '',
      lat: Number(t.office_lat ?? t.office?.lat ?? 0),
      lng: Number(t.office_long ?? t.office?.lng ?? 0),
      radius: Number(t.geofence_radius ?? t.office?.radius ?? 50),
      ipPrefix: t.ip_prefix || t.office?.ipPrefix || '',
    },
  };
}

export function normalizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    tenantId: u.tenant_id || u.tenantId || null,
    nik: String(u.nik || ''),
    fullName: u.full_name || u.fullName || u.name || 'Pengguna',
    role: normalizeRole(u.role),
    position: u.position || 'Staf',
    department: u.department || '',
    joinedAt: String(u.joined_at || u.joinedAt || u.created_at || '').slice(0, 10),
    leftAt: u.left_at ? String(u.left_at).slice(0, 10) : undefined,
    active: u.is_active !== undefined ? Boolean(u.is_active) : u.active !== false,
    mustChangePassword: Boolean(u.must_change_password ?? u.mustChangePassword),
  };
}

export function normalizeAttendance(a) {
  if (!a) return null;
  const checkInIso =
    a.check_in_time || a.checkIn || a.created_at || new Date().toISOString();
  return {
    id: a.id,
    tenantId: a.tenant_id || a.tenantId || '',
    userId: a.user_id || a.userId || a.users?.id || '',
    employeeName: a.users?.full_name || a.employeeName || '',
    employeeNik: a.users?.nik || a.employeeNik || '',
    date: dateKey(checkInIso),
    checkIn: checkInIso,
    checkOut: a.check_out_time || a.checkOut || undefined,
    distance: Number(a.distance_meters ?? a.distance_m ?? a.distance ?? 0),
    accuracy: Number(a.accuracy_m ?? a.accuracy ?? 15),
    lat: Number(a.lat ?? 0),
    lng: Number(a.long ?? a.lng ?? 0),
    photo: a.photo_url || a.photo || null,
    checkoutPhoto: a.checkout_photo_url || a.checkoutPhoto || null,
    status: a.status === 'terlambat' ? 'terlambat' : 'tepat',
  };
}

export function normalizeJournal(j) {
  if (!j) return null;
  const att = j.attendances || {};
  const createdDate =
    att.check_in_time || j.created_at || new Date().toISOString();
  return {
    id: j.id,
    tenantId: j.tenant_id || j.tenantId || '',
    userId: att.user_id || j.user_id || j.userId || '',
    attendanceId: j.attendance_id || j.attendanceId || '',
    date: dateKey(createdDate),
    title: j.task_title || j.title || '',
    description: j.description || '',
    minutes: Number(j.duration_minutes ?? j.minutes ?? 60),
    status: j.task_status || 'selesai',
    review: normalizeReview(j.status),
    note: j.admin_note || j.reviewer_note || j.note || '',
    reviewedAt: j.reviewed_at || j.reviewedAt || undefined,
  };
}

export function normalizeAudit(e) {
  if (!e) return null;
  return {
    id: e.id,
    tenantId: e.tenant_id || e.tenantId || '',
    at: e.created_at || e.at || new Date().toISOString(),
    actor: e.actor_name || e.actor || 'Sistem',
    action: e.action || 'EVENT',
    detail: e.detail || '',
  };
}
