import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import * as Sentry from '@sentry/node';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

if (process.env.SENTRY_DSN) {
  Sentry.init({ dsn: process.env.SENTRY_DSN });
}

const app = express();
const PORT = process.env.PORT || 5000;
const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret) {
  console.error('JWT_SECRET belum diatur di environment.');
  process.exit(1);
}

// 1. Aktifkan HTTP Security Headers
app.use(helmet());

// 2. Batasi CORS hanya untuk domain produksi frontend & local dev
const allowedOrigins = [
  process.env.FRONTEND_URL, // domain produksi frontend tim
  'http://localhost:5173',  // sesuaikan port dev frontend jika masih dipakai
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Diblokir oleh kebijakan CORS'));
      }
    },
    credentials: true,
  })
);

app.use(express.json());
app.use((req, _res, next) => {
  req.body = req.body || {};
  next();
});

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      return callback(new Error('Tipe foto tidak didukung. Gunakan JPEG, PNG, atau WebP.'));
    }
    callback(null, true);
  }
});

// Inisialisasi Supabase Client
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('❌ Kredensial Supabase belum diatur di file .env!');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

const getPagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 10));
  return { page, limit, from: (page - 1) * limit, to: page * limit - 1 };
};

const paginationMeta = (count, page, limit) => ({
  totalRows: count || 0,
  totalPages: Math.ceil((count || 0) / limit),
  currentPage: page,
  page,
  limit
});

const dateBoundary = (date, endOfDay = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return null;
  const parsed = new Date(`${date}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
    ? null
    : parsed.toISOString();
};

const isUserActive = (user) => user.is_active !== false && user.active !== false;

const requireRole = (req, res, roles) => {
  if (!roles.includes(req.user.role)) {
    res.status(403).json({ success: false, message: 'Akses ditolak.' });
    return false;
  }
  return true;
};

const logAudit = async (req, action, detail, tenantId = req.user?.tenant_id || null) => {
  const { error } = await supabase.from('audit_logs').insert([{
    tenant_id: tenantId,
    actor_name: req.user?.full_name || req.user?.nik || 'System',
    action,
    detail
  }]);

  if (error) {
    console.error(`Gagal mencatat audit ${action}:`, error.message);
    throw new Error(`Gagal mencatat audit log: ${error.message}`);
  }
};

const uploadAttendancePhoto = async (file, tenantId, userId) => {
  if (!file) return null;
  if (file.size > MAX_UPLOAD_BYTES || !ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
    throw new Error('Foto harus berformat JPEG, PNG, atau WebP dengan ukuran maksimal 2 MB.');
  }

  const extension = file.mimetype === 'image/jpeg' ? 'jpg' : file.mimetype.split('/')[1];
  const filePath = `${tenantId}/${userId}/${Date.now()}-${randomBytes(8).toString('hex')}.${extension}`;
  const { data, error } = await supabase.storage
    .from('attendance-photos')
    .upload(filePath, file.buffer, { contentType: file.mimetype, upsert: false });

  if (error) throw new Error(`Foto presensi gagal diunggah: ${error.message}`);
  const { data: publicUrl } = supabase.storage.from('attendance-photos').getPublicUrl(data.path);
  return publicUrl.publicUrl;
};

const readLegacyPhoto = (value) => {
  if (typeof value !== 'string') return null;
  const match = value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error('Format data foto tidak valid.');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran foto harus maksimal 2 MB.');
  }
  return { buffer, mimetype: match[1], size: buffer.length };
};

const readAttendancePhotoUrl = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('URL foto presensi tidak valid.');
  }

  const bucketPrefix = '/storage/v1/object/public/attendance-photos/';
  const supabaseOrigin = new URL(supabaseUrl).origin;
  if (url.origin !== supabaseOrigin || !url.pathname.startsWith(bucketPrefix)) {
    throw new Error('URL foto presensi harus berasal dari bucket attendance-photos.');
  }

  return url.toString();
};

const getTenantForRequest = async (tenantId) => {
  const { data, error } = await supabase
    .from('tenants')
    .select('*')
    .eq('id', tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
};

const getUserIdsMatching = async (search, tenantId = null) => {
  if (!search) return null;
  const searchUsers = async (column) => {
    let query = supabase.from('users').select('id').ilike(column, `%${search}%`);
    if (tenantId) query = query.eq('tenant_id', tenantId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data || [];
  };
  const [byName, byNik] = await Promise.all([searchUsers('full_name'), searchUsers('nik')]);
  return [...new Set([...byName, ...byNik].map((user) => user.id))];
};

const buildAttendanceTrend = (rows, startDate, employeeCount = 0) => {
  const days = Array.from({ length: 14 }, (_value, index) => {
    const date = new Date(startDate);
    date.setDate(date.getDate() + index);
    return {
      date: date.toISOString().slice(0, 10),
      tepat: 0,
      terlambat: 0,
      alpa: employeeCount
    };
  });
  const byDate = new Map(days.map((day) => [day.date, day]));
  for (const attendance of rows) {
    const day = byDate.get(String(attendance.check_in_time).slice(0, 10));
    if (!day) continue;
    if (attendance.status === 'terlambat') day.terlambat += 1;
    else day.tepat += 1;
    day.alpa = Math.max(0, employeeCount - day.tepat - day.terlambat);
  }
  return days;
};

const buildEmployeePerformance = (rows) => {
  const performance = new Map();
  for (const row of rows) {
    const current = performance.get(row.user_id) || {
      user_id: row.user_id,
      full_name: row.users?.full_name || '',
      nik: row.users?.nik || '',
      attendances: 0,
      tepat: 0,
      terlambat: 0
    };
    current.attendances += 1;
    if (row.status === 'terlambat') current.terlambat += 1;
    else current.tepat += 1;
    performance.set(row.user_id, current);
  }
  return [...performance.values()]
    .map((row) => ({
      ...row,
      punctuality_rate: row.attendances ? Math.round((row.tepat / row.attendances) * 100) : 0
    }))
    .sort((a, b) => b.punctuality_rate - a.punctuality_rate || b.attendances - a.attendances)
    .slice(0, 10)
    .map((row, index) => ({ rank: index + 1, ...row }));
};

// ==========================================
// FUNGSI UTILITY: Haversine Formula (Geofencing Lapis 3)
// ==========================================
const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3; // Radius bumi dalam meter
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // Jarak dalam meter
};

// ==========================================
// MIDDLEWARE: Autentikasi JWT
// ==========================================
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: 'Akses ditolak. Token tidak ditemukan.' });
  }

  try {
    const decoded = jwt.verify(token, jwtSecret);
    req.user = decoded; // { id, tenant_id, nik, role }
    next();
  } catch (err) {
    return res.status(403).json({ success: false, message: 'Token tidak valid atau telah kadaluwarsa.' });
  }
};

// ==========================================
// 1. ENDPOINT AUTH: LOGIN (Super Admin, Company Admin, Employee)
// ==========================================
app.post('/api/v1/auth/login', async (req, res) => {
  const { nik, password, company_code, license_key, company_license } = req.body;
  const tenantCredential = company_code || license_key || company_license;

  if (!nik || !password) {
    return res.status(400).json({ success: false, message: 'NIK dan Password wajib diisi.' });
  }

  try {
    let tenant = null;
    let query = supabase.from('users').select('*, tenants(*)');

    if (!tenantCredential) {
      // Login khusus SUPER_ADMIN tanpa lisensi perusahaan
      query = query.eq('nik', nik).eq('role', 'SUPER_ADMIN');
    } else {
      let tenantQuery = supabase.from('tenants').select('*');
      tenantQuery = company_code
        ? tenantQuery.eq('company_code', String(company_code).trim().toUpperCase())
        : tenantQuery.eq('license_key', tenantCredential);
      const { data: tenantData, error: tenantErr } = await tenantQuery.maybeSingle();

      if (tenantErr || !tenantData) {
        return res.status(404).json({ success: false, message: 'Lisensi perusahaan tidak valid.' });
      }
      tenant = tenantData;
      query = query.eq('nik', nik).eq('tenant_id', tenant.id);
    }

    const { data: users, error } = await query;

    if (error || !users || users.length === 0) {
      return res.status(404).json({ success: false, message: 'Kredensial tidak ditemukan.' });
    }

    const user = users[0];
    tenant = tenant || user.tenants;

    if (!isUserActive(user)) {
      return res.status(403).json({ success: false, message: 'Akun pengguna tidak aktif.' });
    }

    if (user.role !== 'SUPER_ADMIN') {
      if (tenant?.suspended) {
        return res.status(403).json({ success: false, message: 'Akun perusahaan sedang ditangguhkan.' });
      }
      if (tenant?.active_until && new Date(tenant.active_until) < new Date()) {
        return res.status(403).json({ success: false, message: 'Masa aktif lisensi perusahaan telah berakhir.' });
      }
    }

    // Verifikasi Password
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({ success: false, message: 'NIK atau Password salah.' });
    }

    // Buat JWT Token
    const token = jwt.sign(
      {
        id: user.id,
        tenant_id: user.tenant_id,
        nik: user.nik,
        role: user.role,
        full_name: user.full_name
      },
      jwtSecret,
      { expiresIn: '1d' }
    );

    await logAudit({
      user: { id: user.id, tenant_id: user.tenant_id, nik: user.nik, full_name: user.full_name },
      body: {}
    }, 'LOGIN', `Login berhasil untuk ${user.nik}.`, user.tenant_id);

    const profile = {
      id: user.id,
      tenant_id: user.tenant_id,
      company_name: tenant?.company_name || 'System Owner',
      nik: user.nik,
      full_name: user.full_name,
      role: user.role,
      email: user.email || null,
      phone: user.phone || null,
      position: user.position || null,
      department: user.department || null,
      joined_at: user.joined_at || null,
      must_change_password: user.must_change_password === true,
      tenant: tenant || null
    };

    res.status(200).json({
      success: true,
      message: 'Login berhasil.',
      token,
      user: profile,
      data: profile
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 2. ENDPOINT PROVISIONING USER (Super Admin & Company Admin)
// ==========================================
app.post('/api/v1/employees', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;

  const { nik, full_name, position, department, initial_password, tenant_id: bodyTenantId, role: bodyRole } = req.body;
  const targetTenantId = req.user.role === 'SUPER_ADMIN' ? bodyTenantId : req.user.tenant_id;
  const targetRole = req.user.role === 'SUPER_ADMIN' && bodyRole ? bodyRole : 'EMPLOYEE';
  if (!nik || !full_name || !targetTenantId) {
    return res.status(400).json({ success: false, message: 'NIK, nama lengkap, dan tenant_id wajib diisi.' });
  }
  if (!['COMPANY_ADMIN', 'EMPLOYEE'].includes(targetRole)) {
    return res.status(400).json({ success: false, message: 'Role pengguna tidak valid.' });
  }
  if (req.user.role === 'COMPANY_ADMIN' && targetRole !== 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Company Admin hanya dapat membuat akun karyawan.' });
  }

  try {
    const tenant = await getTenantForRequest(targetTenantId);
    if (!tenant) return res.status(404).json({ success: false, message: 'Tenant tidak ditemukan.' });
    if (tenant.suspended || (tenant.active_until && new Date(tenant.active_until) < new Date())) {
      return res.status(403).json({ success: false, message: 'Tenant tidak aktif atau lisensinya kedaluwarsa.' });
    }

    if (targetRole === 'EMPLOYEE') {
      const { count, error: countError } = await supabase
        .from('users')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', targetTenantId)
        .eq('role', 'EMPLOYEE')
        .neq('active', false);
      if (countError) return res.status(400).json({ success: false, message: countError.message });
      if ((count || 0) >= Number(tenant.max_users || 0)) {
        return res.status(409).json({ success: false, message: 'Kuota karyawan perusahaan telah penuh.' });
      }
    }

    const temporaryPassword = initial_password || `Hdr-${randomBytes(4).toString('hex').toUpperCase()}`;
    const password_hash = await bcrypt.hash(temporaryPassword, 10);
    const { data, error } = await supabase
      .from('users')
      .insert([{
        tenant_id: targetTenantId,
        nik,
        password_hash,
        role: targetRole,
        full_name,
        position: position || 'Staf',
        ...(department !== undefined ? { department } : {}),
        must_change_password: true,
        active: true,
        joined_at: new Date().toISOString().slice(0, 10)
      }])
      .select('id, tenant_id, nik, full_name, role, position, department, joined_at, must_change_password')
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ success: false, message: 'NIK sudah terdaftar di perusahaan ini.' });
      }
      return res.status(400).json({ success: false, message: error.message });
    }
    await logAudit(req, 'CREATE_EMPLOYEE', `Membuat akun ${targetRole} ${nik} untuk tenant ${targetTenantId}.`, targetTenantId);
    res.status(201).json({
      success: true,
      message: `Akun ${targetRole} berhasil dibuat.`,
      data: { ...data, temporary_password: temporaryPassword }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 3. [CREATE] - Check-In dengan Validasi Geofencing (Lapis 3)
// ==========================================
app.post(['/api/v1/attendances/checkin', '/api/v1/attendances/check-in'], authenticateToken, upload.single('photo'), async (req, res) => {
  const { id: user_id, tenant_id, role } = req.user;
  const lat = Number(req.body.lat);
  const longitude = Number(req.body.long ?? req.body.lng);

  if (role === 'SUPER_ADMIN' || !tenant_id) {
    return res.status(403).json({ success: false, message: 'Akun Super Admin tidak melakukan absensi harian.' });
  }
  if (!Number.isFinite(lat) || !Number.isFinite(longitude) || lat < -90 || lat > 90 || longitude < -180 || longitude > 180) {
    return res.status(400).json({ success: false, message: 'Koordinat GPS tidak valid.' });
  }

  try {
    const tenant = await getTenantForRequest(tenant_id);
    if (!tenant || tenant.office_lat == null || tenant.office_long == null) {
      return res.status(404).json({ success: false, message: 'Data lokasi kantor tenant tidak ditemukan.' });
    }

    const distance = calculateDistance(lat, longitude, Number(tenant.office_lat), Number(tenant.office_long));
    const radius = Number(tenant.geofence_radius) || 50;
    if (distance > radius) {
      return res.status(403).json({
        success: false,
        message: `Gagal Check-In: jarak Anda ${Math.round(distance)} meter; radius kantor ${radius} meter.`
      });
    }

    const { data: activeAttendance, error: activeAttendanceError } = await supabase
      .from('attendances')
      .select('id')
      .eq('user_id', user_id)
      .gte('check_in_time', new Date(new Date().setHours(0, 0, 0, 0)).toISOString())
      .is('check_out_time', null)
      .maybeSingle();
    if (activeAttendanceError) return res.status(400).json({ success: false, message: activeAttendanceError.message });
    if (activeAttendance) return res.status(409).json({ success: false, message: 'Anda sudah melakukan check-in hari ini.' });

    const photoFile = req.file || readLegacyPhoto(req.body.photo_base64);
    const uploadedPhotoUrl = photoFile
      ? await uploadAttendancePhoto(photoFile, tenant_id, user_id)
      : null;
    const photoUrl = uploadedPhotoUrl || readAttendancePhotoUrl(req.body.photo_url);
    const now = new Date();
    const [workHour, workMinute] = String(tenant.work_start || '08:00').slice(0, 5).split(':').map(Number);
    const graceMinutes = Number(tenant.grace_min) || 0;
    const startMinutes = workHour * 60 + workMinute + graceMinutes;
    const status = now.getHours() * 60 + now.getMinutes() > startMinutes ? 'terlambat' : 'tepat';
    const attendance = {
      tenant_id,
      user_id,
      check_in_time: now.toISOString(),
      lat,
      long: longitude,
      photo_url: photoUrl,
      accuracy_m: Number(req.body.accuracy_m ?? req.body.accuracy) || 15,
      status
    };

    let insertResult = await supabase.from('attendances')
      .insert([{ ...attendance, distance_meters: Math.round(distance) }])
      .select()
      .single();
    if (insertResult.error && ['42703', 'PGRST204'].includes(insertResult.error.code)) {
      insertResult = await supabase.from('attendances')
        .insert([{ ...attendance, distance_m: Math.round(distance) }])
        .select()
        .single();
    }
    if (insertResult.error) return res.status(400).json({ success: false, message: insertResult.error.message });

    await logAudit(req, 'CHECK_IN', `Check-in karyawan ${req.user.full_name || req.user.nik} pada ${now.toISOString()}.`);
    res.status(201).json({
      success: true,
      message: 'Berhasil Check-In di dalam area kantor!',
      distance_meters: Math.round(distance),
      data: insertResult.data
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
// ==========================================
// 4. [READ] - Mengambil Data Absensi (Terisolasi Tenant)
// ==========================================
app.get('/api/v1/attendances', authenticateToken, async (req, res) => {
  const { tenant_id, role, id: user_id } = req.user;
  const { page, limit, from: rangeFrom, to: rangeTo } = getPagination(req.query);
  const { date, start_date, end_date, search, status, user_id: filterUserId } = req.query;
  try {
    let query = supabase.from('attendances').select('*, users!inner(id, nik, full_name)', { count: 'exact' });
    if (role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', tenant_id);
    }
    if (role === 'EMPLOYEE') {
      query = query.eq('user_id', user_id);
    }
    if (role !== 'EMPLOYEE' && filterUserId) query = query.eq('user_id', filterUserId);
    if (status) query = query.eq('status', status);
    const fromDate = date || start_date || req.query.from;
    const toDate = date || end_date || req.query.to;
    if (fromDate) {
      const start = dateBoundary(String(fromDate));
      if (!start) return res.status(400).json({ success: false, message: 'Tanggal mulai tidak valid; gunakan YYYY-MM-DD.' });
      query = query.gte('check_in_time', start);
    }
    if (toDate) {
      const end = dateBoundary(String(toDate), true);
      if (!end) return res.status(400).json({ success: false, message: 'Tanggal akhir tidak valid; gunakan YYYY-MM-DD.' });
      query = query.lte('check_in_time', end);
    }
    if (fromDate && toDate && new Date(fromDate) > new Date(toDate)) {
      return res.status(400).json({ success: false, message: 'Tanggal mulai tidak boleh setelah tanggal akhir.' });
    }

    if (search) {
      const matchingIds = await getUserIdsMatching(String(search), role === 'SUPER_ADMIN' ? null : tenant_id);
      if (!matchingIds.length) {
        return res.status(200).json({
          success: true,
          data: [],
          pagination: paginationMeta(0, page, limit),
          totalRows: 0,
          totalPages: 0,
          currentPage: page
        });
      }
      query = query.in('user_id', matchingIds);
    }
    const { data, error, count } = await query
      .order('check_in_time', { ascending: false })
      .range(rangeFrom, rangeTo);
    if (error) return res.status(400).json({ success: false, message: error.message });
    const pagination = paginationMeta(count, page, limit);
    res.status(200).json({ success: true, data, pagination, ...pagination });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
// ==========================================
// 5. [UPDATE] - Check-Out
// ==========================================
app.put('/api/v1/attendances/checkout/:id', authenticateToken, upload.single('photo'), async (req, res) => {
  const { id } = req.params;
  const { tenant_id, role, id: user_id } = req.user;
  try {
    let attendanceQuery = supabase.from('attendances').select('*').eq('id', id);
    if (role === 'EMPLOYEE') {
      attendanceQuery = attendanceQuery.eq('user_id', user_id);
    } else if (role !== 'SUPER_ADMIN') {
      attendanceQuery = attendanceQuery.eq('tenant_id', tenant_id);
    }
    const { data: attendance, error: attendanceError } = await attendanceQuery.maybeSingle();
    if (attendanceError) return res.status(400).json({ success: false, message: attendanceError.message });
    if (!attendance) {
      return res.status(404).json({ success: false, message: 'Data absensi tidak ditemukan atau tidak diizinkan.' });
    }
    if (attendance.check_out_time) {
      return res.status(409).json({ success: false, message: 'Presensi ini sudah check-out.' });
    }

    const { data: journals, error: journalError } = await supabase
      .from('work_journals')
      .select('id')
      .eq('attendance_id', id)
      .limit(1);
    if (journalError) return res.status(400).json({ success: false, message: journalError.message });
    if (!journals?.length) {
      return res.status(400).json({ success: false, message: 'Buat minimal satu jurnal kerja sebelum check-out.' });
    }

    const tenant = await getTenantForRequest(attendance.tenant_id);
    if (!tenant || tenant.office_lat == null || tenant.office_long == null) {
      return res.status(404).json({ success: false, message: 'Data lokasi kantor tenant tidak ditemukan.' });
    }
    const lat = Number(req.body.lat);
    const longitude = Number(req.body.long ?? req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(longitude)) {
      return res.status(400).json({ success: false, message: 'Koordinat GPS wajib disertakan untuk check-out.' });
    }
    const distance = calculateDistance(lat, longitude, Number(tenant.office_lat), Number(tenant.office_long));
    const radius = Number(tenant.geofence_radius) || 50;
    if (distance > radius) {
      return res.status(403).json({ success: false, message: `Check-out di luar radius kantor (${Math.round(distance)}m; maksimal ${radius}m).` });
    }

    const now = new Date();
    const [workHour, workMinute] = String(tenant.work_end || '17:00').slice(0, 5).split(':').map(Number);
    if (now.getHours() * 60 + now.getMinutes() < workHour * 60 + workMinute) {
      return res.status(403).json({ success: false, message: 'Check-out hanya dapat dilakukan setelah jam kerja berakhir.' });
    }
    const photoFile = req.file || readLegacyPhoto(req.body.photo_base64);
    const checkoutPhotoUrl = photoFile
      ? await uploadAttendancePhoto(photoFile, attendance.tenant_id, attendance.user_id)
      : readAttendancePhotoUrl(req.body.photo_url);

    const { data, error } = await supabase
      .from('attendances')
      .update({
        check_out_time: now.toISOString(),
        checkout_lat: lat,
        checkout_long: longitude,
        ...(checkoutPhotoUrl ? { checkout_photo_url: checkoutPhotoUrl } : {})
      })
      .eq('id', id)
      .select()
      .single();
    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'CHECK_OUT', `Check-out attendance ${id}.`, attendance.tenant_id);
    res.status(200).json({ success: true, message: 'Berhasil Check-Out!', data });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});
// ==========================================
// 6. [DELETE] - Menghapus Data Absensi
// ==========================================
app.delete('/api/v1/attendances/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { tenant_id, role } = req.user;
  if (role !== 'SUPER_ADMIN' && role !== 'COMPANY_ADMIN') {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  try {
    let query = supabase.from('attendances').delete().eq('id', id);
    if (role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', tenant_id);
    }

    const { data, error } = await query.select('id, tenant_id, user_id');
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Data absensi tidak ditemukan atau tidak diizinkan.'
      });
    }

    await logAudit(req, 'DELETE_ATTENDANCE', `Menghapus presensi ${id}.`, data[0].tenant_id);
    return res.status(200).json({
      success: true,
      message: `Data absensi dengan ID ${id} berhasil dihapus.`
    });
    
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 1.A: AUTH & PROFIL USER (Ganti Password & Update Profil)
// =========================================================================

// 1. Ganti Password (Wajib saat login pertama kali / ForcePassword)
const changePasswordHandler = async (req, res) => {
  const { old_password, new_password } = req.body;
  const userId = req.user.id;

  if (!new_password) {
    return res.status(400).json({ success: false, message: 'Password baru wajib diisi.' });
  }

  try {
    const { data: user, error: fetchErr } = await supabase
      .from('users')
      .select('password_hash, must_change_password')
      .eq('id', userId)
      .single();

    if (fetchErr || !user) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }

    if (!(user.must_change_password === true && !old_password)) {
      const isMatch = old_password && await bcrypt.compare(old_password, user.password_hash);
      if (!isMatch) {
        return res.status(401).json({ success: false, message: 'Password lama tidak sesuai.' });
      }
    }

    const new_password_hash = await bcrypt.hash(new_password, 10);
    const { error: updateErr } = await supabase
      .from('users')
      .update({ password_hash: new_password_hash, must_change_password: false })
      .eq('id', userId);

    if (updateErr) {
      console.error('Gagal memperbarui password:', updateErr.message);
      return res.status(500).json({ success: false, message: 'Gagal memperbarui password.' });
    }

    await logAudit(req, 'CHANGE_PASSWORD', 'Password akun diperbarui.');
    res.status(200).json({ success: true, message: 'Password berhasil diperbarui.' });
  } catch (err) {
    console.error('Terjadi kesalahan saat mengganti password:', err);
    res.status(500).json({ success: false, message: 'Gagal memperbarui password.' });
  }
};
app.put('/api/v1/auth/change-password', authenticateToken, changePasswordHandler);
app.patch('/api/v1/auth/change-password', authenticateToken, changePasswordHandler);

// 2. Ambil & Update Profil Sendiri
app.get('/api/v1/profile', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, tenant_id, nik, full_name, role, email, phone, position, department, joined_at, left_at, must_change_password, created_at, tenants(company_name, license_key, code)')
      .eq('id', req.user.id)
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    const { data: workHistory, error: historyError } = await supabase
      .from('users')
      .select('id, tenant_id, role, position, department, joined_at, left_at, tenants(company_name)')
      .eq('nik', data.nik)
      .order('joined_at', { ascending: false });
    if (historyError) return res.status(400).json({ success: false, message: historyError.message });
    res.status(200).json({ success: true, data: { ...data, work_history: workHistory || [] } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/v1/profile', authenticateToken, async (req, res) => {
  const allowedFields = ['full_name', 'email', 'phone', 'position', 'department'];
  const updateData = Object.fromEntries(
    allowedFields.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]])
  );
  if (!Object.keys(updateData).length) {
    return res.status(400).json({ success: false, message: 'Tidak ada data profil yang diperbarui.' });
  }

  try {
    const { data, error } = await supabase
      .from('users')
      .update(updateData)
      .eq('id', req.user.id)
      .select('id, tenant_id, nik, full_name, role, email, phone, position, department, joined_at')
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'UPDATE_PROFILE', 'Profil pengguna diperbarui.');
    res.status(200).json({ success: true, message: 'Profil berhasil diperbarui.', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 1.B: MANAJEMEN KARYAWAN LENGKAP (Halaman AdminKaryawan)
// =========================================================================

// 1. Ambil Semua Karyawan di Perusahaan (Tenant)
app.get('/api/v1/employees', authenticateToken, async (req, res) => {
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  const { page, limit, from, to } = getPagination(req.query);
  try {
    let query = supabase
      .from('users')
      .select('id, tenant_id, nik, full_name, role, email, phone, position, department, active, joined_at, left_at, created_at', { count: 'exact' });

    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }
    if (req.query.status === 'active') query = query.eq('active', true);
    if (req.query.status === 'inactive') query = query.eq('active', false);
    if (req.query.role) query = query.eq('role', req.query.role);
    if (req.query.search) {
      const ids = await getUserIdsMatching(String(req.query.search), req.user.role === 'SUPER_ADMIN' ? null : req.user.tenant_id);
      if (!ids.length) {
        return res.status(200).json({ success: true, data: [], pagination: paginationMeta(0, page, limit), totalRows: 0, totalPages: 0, currentPage: page });
      }
      query = query.in('id', ids);
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) return res.status(400).json({ success: false, message: error.message });

    const pagination = paginationMeta(count, page, limit);
    res.status(200).json({
      success: true,
      data: (data || []).map((employee) => ({ ...employee, is_active: employee.active !== false })),
      pagination,
      ...pagination
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Edit Data Karyawan (Nama, NIK, atau Reset Password)
app.put('/api/v1/employees/:id', authenticateToken, async (req, res) => {
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  const { id } = req.params;
  const { full_name, nik, role, reset_password, position, department, email, phone } = req.body;
  const updatePayload = {};

  if (full_name) updatePayload.full_name = full_name;
  if (nik) updatePayload.nik = nik;
  if (role && ['COMPANY_ADMIN', 'EMPLOYEE'].includes(role)) updatePayload.role = role;
  if (position !== undefined) updatePayload.position = position;
  if (department !== undefined) updatePayload.department = department;
  if (email !== undefined) updatePayload.email = email;
  if (phone !== undefined) updatePayload.phone = phone;
  if (reset_password) {
    updatePayload.password_hash = await bcrypt.hash(reset_password, 10);
    updatePayload.must_change_password = true;
  }
  if (!Object.keys(updatePayload).length) return res.status(400).json({ success: false, message: 'Tidak ada data yang diperbarui.' });

  try {
    let query = supabase.from('users').update(updatePayload).eq('id', id);
    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }

    const { data, error } = await query.select('id, tenant_id, nik, full_name, role, position, department');
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) return res.status(404).json({ success: false, message: 'Karyawan tidak ditemukan.' });

    await logAudit(req, 'UPDATE_EMPLOYEE', `Memperbarui akun karyawan ${data[0].nik}.`, data[0].tenant_id);
    res.status(200).json({ success: true, message: 'Data karyawan diperbarui.', data: data[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.patch('/api/v1/employees/:id/status', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;
  const active = req.body.is_active ?? req.body.active;
  if (typeof active !== 'boolean') {
    return res.status(400).json({ success: false, message: 'is_active harus bernilai boolean.' });
  }

  try {
    const updatePayload = { active, left_at: active ? null : new Date().toISOString().slice(0, 10) };
    let query = supabase.from('users').update(updatePayload).eq('id', req.params.id).eq('role', 'EMPLOYEE');
    if (req.user.role !== 'SUPER_ADMIN') query = query.eq('tenant_id', req.user.tenant_id);
    const { data, error } = await query.select('id, tenant_id, nik, full_name, role, active, left_at').maybeSingle();
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data) return res.status(404).json({ success: false, message: 'Karyawan tidak ditemukan.' });

    await logAudit(req, active ? 'ACTIVATE_EMPLOYEE' : 'DEACTIVATE_EMPLOYEE', `${active ? 'Mengaktifkan' : 'Menonaktifkan'} akun ${data.nik}.`, data.tenant_id);
    return res.status(200).json({ success: true, message: 'Status akun berhasil diperbarui.', data: { ...data, is_active: data.active } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/v1/employees/:id/reset-password', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;

  try {
    const temporaryPassword = `Hdr-${randomBytes(4).toString('hex').toUpperCase()}`;
    let query = supabase.from('users')
      .update({ password_hash: await bcrypt.hash(temporaryPassword, 10), must_change_password: true })
      .eq('id', req.params.id)
      .eq('role', 'EMPLOYEE');
    if (req.user.role !== 'SUPER_ADMIN') query = query.eq('tenant_id', req.user.tenant_id);
    const { data, error } = await query.select('id, tenant_id, nik, full_name').maybeSingle();
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data) return res.status(404).json({ success: false, message: 'Karyawan tidak ditemukan.' });

    await logAudit(req, 'PASSWORD_RESET', `Reset password akun ${data.nik}.`, data.tenant_id);
    return res.status(200).json({
      success: true,
      message: 'Password sementara berhasil dibuat.',
      data: { ...data, temporary_password: temporaryPassword, must_change_password: true }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// 3. Hapus Karyawan
app.delete('/api/v1/employees/:id', authenticateToken, async (req, res) => {
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  const { id } = req.params;
  try {
    let query = supabase.from('users').delete().eq('id', id);
    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }

    const { data, error } = await query.select('id, tenant_id, nik');
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data?.length) return res.status(404).json({ success: false, message: 'Karyawan tidak ditemukan.' });

    await logAudit(req, 'DELETE_EMPLOYEE', `Menghapus akun karyawan ${data[0].nik}.`, data[0].tenant_id);
    res.status(200).json({ success: true, message: 'Karyawan berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 1.C: JURNAL KERJA HARIAN (Halaman EmployeeJurnal & AdminJurnal)
// =========================================================================

// 1. [CREATE] Tambah Jurnal Kerja Baru (Oleh Karyawan)
app.post('/api/v1/journals', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['EMPLOYEE'])) return;
  const { attendance_id, task_title, description, duration_minutes, task_status } = req.body;
  const tenant_id = req.user.tenant_id;

  if (!attendance_id || !task_title) {
    return res.status(400).json({ success: false, message: 'ID Absensi dan Judul Tugas wajib diisi.' });
  }
  if (!['selesai', 'berjalan', 'tertunda'].includes(task_status || 'selesai')) {
    return res.status(400).json({ success: false, message: 'task_status tidak valid.' });
  }

  try {
    let attendanceQuery = supabase.from('attendances').select('id, tenant_id, user_id').eq('id', attendance_id);
    if (req.user.role !== 'SUPER_ADMIN') attendanceQuery = attendanceQuery.eq('tenant_id', tenant_id);
    if (req.user.role === 'EMPLOYEE') attendanceQuery = attendanceQuery.eq('user_id', req.user.id);
    const { data: attendance, error: attendanceError } = await attendanceQuery.maybeSingle();
    if (attendanceError) return res.status(400).json({ success: false, message: attendanceError.message });
    if (!attendance) return res.status(404).json({ success: false, message: 'Absensi tidak ditemukan atau tidak diizinkan.' });

    const { data, error } = await supabase
      .from('work_journals')
      .insert([{
        tenant_id,
        attendance_id,
        task_title,
        description: description || '',
        duration_minutes: Number(duration_minutes) > 0 ? Number(duration_minutes) : 60,
        task_status: task_status || 'selesai',
        status: 'PENDING'
      }])
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'CREATE_JOURNAL', `Membuat jurnal "${task_title}".`);
    res.status(201).json({ success: true, message: 'Jurnal kerja berhasil dikirim.', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. [READ] Ambil Daftar Jurnal Kerja (Otomatis join ke data absensi & nama user)
app.get('/api/v1/journals', authenticateToken, async (req, res) => {
  const { tenant_id, role, id: user_id } = req.user;
  const { page, limit, from, to } = getPagination(req.query);

  try {
    let query = supabase
      .from('work_journals')
      .select('*, attendances!inner(user_id, check_in_time, users(nik, full_name))', { count: 'exact' });

    if (role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', tenant_id);
    }

    // Jika karyawan, hanya tampilkan jurnal miliknya sendiri
    if (role === 'EMPLOYEE') {
      query = query.eq('attendances.user_id', user_id);
    }
    const filterUserId = req.query.user_id;
    if (role !== 'EMPLOYEE' && filterUserId) query = query.eq('attendances.user_id', filterUserId);
    const status = req.query.status || req.query.review_status;
    if (status) query = query.eq('status', status);

    if (req.query.search) {
      const search = String(req.query.search);
      let titleQuery = supabase.from('work_journals').select('id').ilike('task_title', `%${search}%`);
      if (role !== 'SUPER_ADMIN') titleQuery = titleQuery.eq('tenant_id', tenant_id);
      const { data: titleMatches, error: titleError } = await titleQuery;
      if (titleError) return res.status(400).json({ success: false, message: titleError.message });

      const usersMatchingSearch = await getUserIdsMatching(search, role === 'SUPER_ADMIN' ? null : tenant_id);
      const matchingUserIds = role === 'EMPLOYEE'
        ? usersMatchingSearch.filter((matchingId) => matchingId === user_id)
        : usersMatchingSearch;
      let userJournalIds = [];
      if (matchingUserIds.length) {
        let attendanceQuery = supabase.from('attendances').select('id').in('user_id', matchingUserIds);
        if (role !== 'SUPER_ADMIN') attendanceQuery = attendanceQuery.eq('tenant_id', tenant_id);
        const { data: matchingAttendances, error: attendanceSearchError } = await attendanceQuery;
        if (attendanceSearchError) return res.status(400).json({ success: false, message: attendanceSearchError.message });
        const attendanceIds = (matchingAttendances || []).map((row) => row.id);
        if (attendanceIds.length) {
          let journalQuery = supabase.from('work_journals').select('id').in('attendance_id', attendanceIds);
          if (role !== 'SUPER_ADMIN') journalQuery = journalQuery.eq('tenant_id', tenant_id);
          const { data: journalsByUser, error: journalSearchError } = await journalQuery;
          if (journalSearchError) return res.status(400).json({ success: false, message: journalSearchError.message });
          userJournalIds = (journalsByUser || []).map((row) => row.id);
        }
      }
      const matchingJournalIds = [...new Set([...(titleMatches || []).map((row) => row.id), ...userJournalIds])];
      if (!matchingJournalIds.length) {
        return res.status(200).json({ success: true, data: [], pagination: paginationMeta(0, page, limit), totalRows: 0, totalPages: 0, currentPage: page });
      }
      query = query.in('id', matchingJournalIds);
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) return res.status(400).json({ success: false, message: error.message });

    const pagination = paginationMeta(count, page, limit);
    res.status(200).json({ success: true, data, pagination, ...pagination });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. [UPDATE] Persetujuan Jurnal (Approve / Reject oleh Admin Perusahaan)
app.patch(['/api/v1/journals/:id/status', '/api/v1/journals/:id/review'], authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;

  const { id } = req.params;
  const status = req.body.status || req.body.review_status;
  const admin_note = req.body.admin_note ?? req.body.note ?? null;

  if (!['APPROVED', 'REJECTED'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status tidak valid (gunakan APPROVED atau REJECTED).' });
  }
  if (status === 'REJECTED' && String(admin_note || '').trim().length < 5) {
    return res.status(400).json({ success: false, message: 'Catatan admin minimal 5 karakter untuk jurnal yang ditolak.' });
  }

  try {
    let query = supabase
      .from('work_journals')
      .update({ status, admin_note, reviewed_at: new Date().toISOString() })
      .eq('id', id);

    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }

    const { data, error } = await query.select();
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) return res.status(404).json({ success: false, message: 'Jurnal tidak ditemukan.' });

    await logAudit(req, status === 'APPROVED' ? 'APPROVE_JOURNAL' : 'REJECT_JOURNAL', `Jurnal ${id} diubah menjadi ${status}.`);
    res.status(200).json({ success: true, message: `Status jurnal diubah menjadi ${status}.`, data: data[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/v1/journals/:id', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['EMPLOYEE'])) return;
  const { task_title, description } = req.body;
  if (!task_title || typeof task_title !== 'string') {
    return res.status(400).json({ success: false, message: 'task_title wajib diisi.' });
  }

  try {
    const { data: journal, error: journalError } = await supabase
      .from('work_journals')
      .select('id, tenant_id, status, attendances!inner(user_id)')
      .eq('id', req.params.id)
      .eq('attendances.user_id', req.user.id)
      .maybeSingle();
    if (journalError) return res.status(400).json({ success: false, message: journalError.message });
    if (!journal) return res.status(404).json({ success: false, message: 'Jurnal tidak ditemukan.' });
    if (!['PENDING', 'REJECTED'].includes(journal.status)) {
      return res.status(409).json({ success: false, message: 'Jurnal yang sudah disetujui tidak dapat diubah.' });
    }

    const { data, error } = await supabase.from('work_journals')
      .update({ task_title, description: description || '', status: 'PENDING', admin_note: null, reviewed_at: null })
      .eq('id', journal.id)
      .select()
      .single();
    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'UPDATE_JOURNAL', `Merevisi jurnal ${journal.id}.`, journal.tenant_id);
    return res.status(200).json({ success: true, message: 'Jurnal diperbarui dan dikirim ulang untuk ditinjau.', data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.patch('/api/v1/journals/bulk-approve', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;
  const { journal_ids, status } = req.body;
  const admin_note = req.body.admin_note ?? null;
  if (!Array.isArray(journal_ids) || journal_ids.length === 0 || journal_ids.length > 100) {
    return res.status(400).json({ success: false, message: 'journal_ids wajib berisi 1 sampai 100 ID jurnal.' });
  }
  if (!['APPROVED', 'REJECTED'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status harus APPROVED atau REJECTED.' });
  }
  if (status === 'REJECTED' && String(admin_note || '').trim().length < 5) {
    return res.status(400).json({ success: false, message: 'Catatan admin minimal 5 karakter untuk jurnal yang ditolak.' });
  }

  try {
    let query = supabase.from('work_journals')
      .update({ status, admin_note, reviewed_at: new Date().toISOString() })
      .in('id', [...new Set(journal_ids)]);
    if (req.user.role !== 'SUPER_ADMIN') query = query.eq('tenant_id', req.user.tenant_id);
    const { data, error } = await query.select('id');
    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, status === 'APPROVED' ? 'BULK_APPROVE_JOURNALS' : 'BULK_REJECT_JOURNALS', `${data.length} jurnal diubah menjadi ${status}.`);
    return res.status(200).json({ success: true, message: `${data.length} jurnal berhasil diproses.`, data, updated_count: data.length });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 2.A: PENGATURAN KANTOR / TENANT (Halaman AdminPengaturan)
// =========================================================================

// 1. Ambil Detail Pengaturan Kantor Saat Ini
app.get('/api/v1/tenant/settings', authenticateToken, async (req, res) => {
  if (!req.user.tenant_id) {
    return res.status(400).json({ success: false, message: 'Akun ini tidak terikat dengan perusahaan manapun.' });
  }

  try {
    const { data, error } = await supabase
      .from('tenants')
      .select('id, company_name, code, license_key, max_users, active_until, suspended, address, office_lat, office_long, geofence_radius, work_start, work_end, grace_min, created_at')
      .eq('id', req.user.tenant_id)
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Perbarui Koordinat GPS Kantor & Nama Perusahaan
app.put('/api/v1/tenant/settings', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN'])) return;

  const allowedFields = ['company_name', 'address', 'office_lat', 'office_long', 'geofence_radius', 'work_start', 'work_end', 'grace_min'];
  const updateData = Object.fromEntries(
    allowedFields.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]])
  );
  if (!Object.keys(updateData).length) return res.status(400).json({ success: false, message: 'Tidak ada pengaturan yang diperbarui.' });
  if (updateData.geofence_radius !== undefined &&
      (!Number.isInteger(Number(updateData.geofence_radius)) || Number(updateData.geofence_radius) < 20 || Number(updateData.geofence_radius) > 200)) {
    return res.status(400).json({ success: false, message: 'geofence_radius harus antara 20 dan 200 meter.' });
  }
  if (updateData.grace_min !== undefined && (!Number.isInteger(Number(updateData.grace_min)) || Number(updateData.grace_min) < 0)) {
    return res.status(400).json({ success: false, message: 'grace_min harus bilangan bulat non-negatif.' });
  }

  try {
    const { data, error } = await supabase
      .from('tenants')
      .update(updateData)
      .eq('id', req.user.tenant_id)
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'UPDATE_SETTINGS', 'Pengaturan kantor diperbarui.');
    res.status(200).json({ success: true, message: 'Pengaturan kantor berhasil disimpan.', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 2.B: PENCARIAN TALENTA & UU PDP CONSENT (Halaman AdminTalenta)
// =========================================================================

// 1. Cari Kandidat Karyawan Berdasarkan NIK (Menyamarkan data sensitif sebelum disetujui)
app.get('/api/v1/talents/search', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN'])) return;
  const search = String(req.query.nik || req.query.search || '').trim();
  if (!search) return res.status(400).json({ success: false, message: 'Parameter nik atau search wajib diisi.' });

  try {
    let query = supabase
      .from('users')
      .select('id, tenant_id, nik, full_name, role, position, department, active, tenants(company_name)')
      .eq('role', 'EMPLOYEE')
      .neq('tenant_id', req.user.tenant_id);
    query = req.query.nik
      ? query.eq('nik', search)
      : query.ilike('full_name', `%${search}%`);
    const { data: users, error } = await query.order('created_at', { ascending: false });
    if (error) return res.status(400).json({ success: false, message: error.message });
    const candidates = (users || []).filter(isUserActive);
    if (!candidates.length) {
      return res.status(404).json({ success: false, message: 'Kandidat dengan NIK tersebut tidak ditemukan.' });
    }

    const enrichedCandidates = await Promise.all(candidates.map(async (candidate) => {
      const { data: consent, error: consentError } = await supabase
        .from('talent_consents')
        .select('id, status, created_at')
        .eq('user_id', candidate.id)
        .eq('requester_tenant_id', req.user.tenant_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (consentError) throw new Error(consentError.message);
      const isApproved = consent?.status === 'APPROVED';
      const nameParts = String(candidate.full_name || '').trim().split(/\s+/);
      const maskedName = nameParts.map((part) => part.length < 2 ? '*' : `${part[0]}${'*'.repeat(Math.min(part.length - 1, 5))}`).join(' ');
      return {
        candidate: { ...candidate, full_name: isApproved ? candidate.full_name : maskedName },
        consent_status: consent?.status || 'NOT_REQUESTED',
        consent_id: consent?.id || null
      };
    }));

    res.status(200).json({
      success: true,
      data: {
        candidate: enrichedCandidates[0].candidate,
        consent_status: enrichedCandidates[0].consent_status,
        consent_id: enrichedCandidates[0].consent_id,
        candidates: enrichedCandidates
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Ajukan Permintaan Akses Rekam Jejak (Request Consent)
app.post('/api/v1/talents/consent', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN'])) return;

  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ success: false, message: 'user_id wajib diisi.' });
  try {
    const { data: pendingConsent, error: pendingError } = await supabase
      .from('talent_consents')
      .select('id')
      .eq('user_id', user_id)
      .eq('requester_tenant_id', req.user.tenant_id)
      .eq('status', 'PENDING')
      .maybeSingle();
    if (pendingError) return res.status(400).json({ success: false, message: pendingError.message });
    if (pendingConsent) return res.status(409).json({ success: false, message: 'Permintaan consent masih menunggu persetujuan.' });

    const { data, error } = await supabase
      .from('talent_consents')
      .insert([{
        user_id,
        requester_tenant_id: req.user.tenant_id,
        status: 'PENDING'
      }])
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'REQUEST_TALENT_CONSENT', `Mengajukan consent untuk user ${user_id}.`);
    res.status(201).json({ success: true, message: 'Permintaan persetujuan akses data berhasil dikirim.', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. Karyawan Melihat & Merespon Permintaan Consent (Approve / Reject)
app.get('/api/v1/talents/my-consents', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('talent_consents')
      .select('id, status, created_at, tenants!requester_tenant_id(company_name)')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.patch('/api/v1/talents/consent/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body; // 'APPROVED' atau 'REJECTED'

  if (!['APPROVED', 'REJECTED'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status tidak valid.' });
  }

  try {
    const { data, error } = await supabase
      .from('talent_consents')
      .update({ status })
      .eq('id', id)
      .eq('user_id', req.user.id)
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'RESPOND_TALENT_CONSENT', `Consent ${id} diubah menjadi ${status}.`);
    res.status(200).json({ success: true, message: `Permintaan akses data telah di-${status}.`, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 4. Lihat Rekam Jejak Kandidat (Hanya jika status CONSENT === 'APPROVED')
app.get('/api/v1/talents/:userId/portfolio', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN'])) return;

  const { userId } = req.params;
  try {
    const { data: consent, error: consentError } = await supabase
      .from('talent_consents')
      .select('status')
      .eq('user_id', userId)
      .eq('requester_tenant_id', req.user.tenant_id)
      .eq('status', 'APPROVED')
      .maybeSingle();

    if (consentError) return res.status(400).json({ success: false, message: consentError.message });
    if (!consent) {
      return res.status(403).json({ success: false, message: 'Akses ditolak: Belum ada persetujuan (UU PDP) dari kandidat.' });
    }

    const { data: attendances, error: attendanceError } = await supabase.from('attendances').select('id').eq('user_id', userId);
    if (attendanceError) return res.status(400).json({ success: false, message: attendanceError.message });
    const { data: journals, error: journalError } = await supabase
      .from('work_journals')
      .select('*, attendances!inner(user_id)')
      .eq('attendances.user_id', userId)
      .eq('status', 'APPROVED');
    if (journalError) return res.status(400).json({ success: false, message: journalError.message });

    res.status(200).json({
      success: true,
      data: {
        total_attendances: attendances?.length || 0,
        approved_journals: journals || []
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 2.C: SUPER ADMIN - MANAJEMEN TENANT (Halaman SuperTenant)
// =========================================================================

// 1. Ambil Semua Perusahaan (Tenants)
app.get('/api/v1/super/tenants', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Khusus Super Admin.' });
  }

  const { page, limit, from, to } = getPagination(req.query);
  try {
    let query = supabase
      .from('tenants')
      .select('*', { count: 'exact' });

    if (req.query.status === 'suspended') query = query.eq('suspended', true);
    if (req.query.status === 'active') query = query.eq('suspended', false);
    if (req.query.search) {
      const search = String(req.query.search);
      const [byName, byCode] = await Promise.all([
        supabase.from('tenants').select('id').ilike('company_name', `%${search}%`),
        supabase.from('tenants').select('id').ilike('code', `%${search}%`)
      ]);
      if (byName.error) return res.status(400).json({ success: false, message: byName.error.message });
      if (byCode.error) return res.status(400).json({ success: false, message: byCode.error.message });
      const matchingTenantIds = [...new Set([...(byName.data || []), ...(byCode.data || [])].map((tenant) => tenant.id))];
      if (!matchingTenantIds.length) {
        return res.status(200).json({ success: true, data: [], pagination: paginationMeta(0, page, limit), totalRows: 0, totalPages: 0, currentPage: page });
      }
      query = query.in('id', matchingTenantIds);
    }

    const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) return res.status(400).json({ success: false, message: error.message });
    const pagination = paginationMeta(count, page, limit);
    res.status(200).json({ success: true, data, pagination, ...pagination });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Daftarkan Perusahaan Baru + Akun Admin Pertamanya Sekaligus
app.post('/api/v1/super/tenants', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Khusus Super Admin.' });
  }

  const { company_name, code, license_key, max_users, active_until, admin_nik, admin_name, admin_password } = req.body;
  if (!company_name || !license_key || !active_until || !admin_nik || !admin_name) {
    return res.status(400).json({ success: false, message: 'Nama, lisensi, masa aktif, dan data admin wajib diisi.' });
  }
  if (code && String(code).trim().length > 10) {
    return res.status(400).json({ success: false, message: 'Kode perusahaan maksimal 10 karakter.' });
  }

  try {
    const tenantCode = code
      ? String(code).trim().toUpperCase()
      : `${String(company_name).replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    // Langkah A: Buat Tenant
    const { data: newTenant, error: tenantErr } = await supabase
      .from('tenants')
      .insert([{
        company_name,
        code: tenantCode,
        license_key,
        max_users: max_users || 50,
        active_until,
        office_lat: -7.600000, // Default koordinat awal
        office_long: 111.900000
      }])
      .select()
      .single();

    if (tenantErr) return res.status(400).json({ success: false, message: tenantErr.message });

    // Langkah B: Buat Akun COMPANY_ADMIN Pertama untuk Tenant Tersebut
    const temporaryPassword = admin_password || `Hdr-${randomBytes(4).toString('hex').toUpperCase()}`;
    const password_hash = await bcrypt.hash(temporaryPassword, 10);
    const { data: newAdmin, error: adminErr } = await supabase
      .from('users')
      .insert([{
        tenant_id: newTenant.id,
        nik: admin_nik,
        full_name: admin_name,
        password_hash,
        role: 'COMPANY_ADMIN',
        position: 'Administrator',
        must_change_password: true,
        active: true
      }])
      .select('id, nik, full_name, role')
      .single();

    if (adminErr) return res.status(400).json({ success: false, message: 'Tenant dibuat, namun gagal membuat admin: ' + adminErr.message });

    await logAudit(req, 'CREATE_TENANT', `Membuat tenant ${newTenant.company_name}.`, newTenant.id);
    res.status(201).json({
      success: true,
      message: 'Perusahaan dan akun Company Admin berhasil dibuat.',
      data: { tenant: newTenant, admin: { ...newAdmin, temporary_password: temporaryPassword, must_change_password: true } }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. Perpanjang Lisensi atau Ubah Kapasitas Perusahaan
app.put('/api/v1/super/tenants/:id', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Khusus Super Admin.' });
  }

  const { id } = req.params;
  const { active_until, max_users, company_name, code, suspended } = req.body;
  const payload = {};
  if (active_until) payload.active_until = active_until;
  if (max_users !== undefined) payload.max_users = max_users;
  if (company_name) payload.company_name = company_name;
  if (code !== undefined) payload.code = String(code).trim().toUpperCase();
  if (suspended !== undefined) payload.suspended = Boolean(suspended);
  if (!Object.keys(payload).length) return res.status(400).json({ success: false, message: 'Tidak ada data tenant yang diperbarui.' });

  try {
    const { data, error } = await supabase
      .from('tenants')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'UPDATE_TENANT', `Memperbarui tenant ${data.company_name}.`, data.id);
    res.status(200).json({ success: true, message: 'Data lisensi perusahaan diperbarui.', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.patch('/api/v1/super/tenants/:id/status', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ success: false, message: 'Khusus Super Admin.' });
  if (typeof req.body.suspended !== 'boolean') {
    return res.status(400).json({ success: false, message: 'suspended harus bernilai boolean.' });
  }
  try {
    const { data, error } = await supabase.from('tenants')
      .update({ suspended: req.body.suspended })
      .eq('id', req.params.id)
      .select('id, company_name, suspended')
      .maybeSingle();
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data) return res.status(404).json({ success: false, message: 'Tenant tidak ditemukan.' });
    await logAudit(req, req.body.suspended ? 'SUSPEND_TENANT' : 'ACTIVATE_TENANT', `Status tenant ${data.company_name} diperbarui.`, data.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.patch('/api/v1/super/tenants/:id/extend', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json({ success: false, message: 'Khusus Super Admin.' });
  const months = Number(req.body.months);
  if (![3, 6, 12].includes(months)) {
    return res.status(400).json({ success: false, message: 'Masa perpanjangan harus 3, 6, atau 12 bulan.' });
  }
  if (req.body.max_users !== undefined &&
      (!Number.isInteger(Number(req.body.max_users)) || Number(req.body.max_users) < 1)) {
    return res.status(400).json({ success: false, message: 'max_users harus bilangan bulat positif.' });
  }

  try {
    const { data: tenant, error: tenantError } = await supabase.from('tenants')
      .select('id, company_name, active_until, max_users')
      .eq('id', req.params.id)
      .maybeSingle();
    if (tenantError) return res.status(400).json({ success: false, message: tenantError.message });
    if (!tenant) return res.status(404).json({ success: false, message: 'Tenant tidak ditemukan.' });
    if (req.body.max_users !== undefined && Number(req.body.max_users) < Number(tenant.max_users || 0)) {
      return res.status(400).json({ success: false, message: 'Kuota baru tidak boleh lebih kecil dari kuota saat ini.' });
    }

    const activeUntil = new Date(Math.max(Date.now(), new Date(tenant.active_until).getTime()));
    activeUntil.setMonth(activeUntil.getMonth() + months);
    const payload = { active_until: activeUntil.toISOString() };
    if (req.body.max_users !== undefined) payload.max_users = Number(req.body.max_users);
    const { data, error } = await supabase.from('tenants')
      .update(payload)
      .eq('id', tenant.id)
      .select()
      .single();
    if (error) return res.status(400).json({ success: false, message: error.message });
    await logAudit(req, 'EXTEND_LICENSE', `Lisensi tenant ${tenant.company_name} diperpanjang ${months} bulan.`, tenant.id);
    return res.status(200).json({ success: true, message: 'Lisensi berhasil diperpanjang.', data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/v1/audit-logs', authenticateToken, async (req, res) => {
  if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;
  const { page, limit, from, to } = getPagination(req.query);
  try {
    let query = supabase.from('audit_logs').select('*', { count: 'exact' });
    if (req.user.role === 'COMPANY_ADMIN') query = query.eq('tenant_id', req.user.tenant_id);
    if (req.query.action) query = query.eq('action', req.query.action);

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) return res.status(400).json({ success: false, message: error.message });
    const pagination = paginationMeta(count, page, limit);
    return res.status(200).json({ success: true, data, pagination, ...pagination });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 2.D: STATISTIK DASHBOARD (Employee, Admin, & Super Admin)
// =========================================================================

app.get('/api/v1/dashboard/summary', authenticateToken, async (req, res) => {
  const { role, tenant_id, id: user_id } = req.user;
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  try {
    const trendStart = new Date();
    trendStart.setUTCDate(trendStart.getUTCDate() - 13);
    trendStart.setUTCHours(0, 0, 0, 0);
    const performanceStart = new Date();
    performanceStart.setUTCDate(performanceStart.getUTCDate() - 29);
    performanceStart.setUTCHours(0, 0, 0, 0);

    if (role === 'SUPER_ADMIN') {
      const { count: totalTenants } = await supabase.from('tenants').select('*', { count: 'exact', head: true });
      const { count: totalUsers } = await supabase.from('users').select('*', { count: 'exact', head: true });
      const { count: employeeCount } = await supabase.from('users').select('*', { count: 'exact', head: true }).eq('role', 'EMPLOYEE');
      const { count: todayAttendances } = await supabase
        .from('attendances')
        .select('*', { count: 'exact', head: true })
        .gte('check_in_time', todayStart.toISOString());
      const { count: auditLogs } = await supabase.from('audit_logs').select('*', { count: 'exact', head: true });
      const { data: trendRows, error: trendError } = await supabase.from('attendances')
        .select('check_in_time, status')
        .gte('check_in_time', trendStart.toISOString());
      if (trendError) return res.status(400).json({ success: false, message: trendError.message });
      const { data: performanceRows, error: performanceError } = await supabase.from('attendances')
        .select('user_id, status, users(full_name, nik)')
        .gte('check_in_time', performanceStart.toISOString());
      if (performanceError) return res.status(400).json({ success: false, message: performanceError.message });

      return res.status(200).json({
        success: true,
        data: {
          totalTenants,
          totalUsers,
          todayAttendances,
          auditLogs,
          attendance_trend_14_days: buildAttendanceTrend(trendRows || [], trendStart, employeeCount || 0),
          employee_performance_30_days: buildEmployeePerformance(performanceRows || [])
        }
      });
    }

    if (role === 'COMPANY_ADMIN') {
      const { count: totalEmployees } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenant_id)
        .eq('role', 'EMPLOYEE');

      const { count: presentToday } = await supabase
        .from('attendances')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenant_id)
        .gte('check_in_time', todayStart.toISOString());

      const { count: pendingJournals } = await supabase
        .from('work_journals')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenant_id)
        .eq('status', 'PENDING');
      const { data: trendRows, error: trendError } = await supabase.from('attendances')
        .select('check_in_time, status')
        .eq('tenant_id', tenant_id)
        .gte('check_in_time', trendStart.toISOString());
      if (trendError) return res.status(400).json({ success: false, message: trendError.message });
      const { data: performanceRows, error: performanceError } = await supabase.from('attendances')
        .select('user_id, status, users(full_name, nik)')
        .eq('tenant_id', tenant_id)
        .gte('check_in_time', performanceStart.toISOString());
      if (performanceError) return res.status(400).json({ success: false, message: performanceError.message });

      return res.status(200).json({
        success: true,
        data: {
          totalEmployees,
          presentToday,
          pendingJournals,
          attendance_trend_14_days: buildAttendanceTrend(trendRows || [], trendStart, totalEmployees || 0),
          employee_performance_30_days: buildEmployeePerformance(performanceRows || [])
        }
      });
    }

    // Jika role === 'EMPLOYEE'
    const { data: todayAttendance } = await supabase
      .from('attendances')
      .select('*')
      .eq('user_id', user_id)
      .gte('check_in_time', todayStart.toISOString())
      .maybeSingle();

    const { count: myTotalAttendances } = await supabase
      .from('attendances')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user_id);

    const { count: myApprovedJournals } = await supabase
      .from('work_journals')
      .select('*, attendances!inner(user_id)', { count: 'exact', head: true })
      .eq('attendances.user_id', user_id)
      .eq('status', 'APPROVED');
    const { data: myTrendRows, error: myTrendError } = await supabase
      .from('attendances')
      .select('check_in_time, status')
      .eq('user_id', user_id)
      .gte('check_in_time', trendStart.toISOString());
    if (myTrendError) return res.status(400).json({ success: false, message: myTrendError.message });

    return res.status(200).json({
      success: true,
      data: {
        todayAttendance,
        myTotalAttendances,
        myApprovedJournals,
        attendance_trend_14_days: buildAttendanceTrend(myTrendRows || [], trendStart, 1)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// MENJALANKAN SERVER
// =========================================================================
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan.' });
});

Sentry.setupExpressErrorHandler(app);
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  return res.status(status).json({ success: false, message: err.message || 'Terjadi kesalahan pada server.' });
});

app.listen(PORT, () => {
  console.log(`🚀 Server HadirIn berjalan di http://localhost:${PORT}`);
});
