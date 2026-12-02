import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Inisialisasi Supabase Client
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('❌ Kredensial Supabase belum diatur di file .env!');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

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
    const jwtSecret = process.env.JWT_SECRET || 'secret';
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
  const { nik, password, company_license } = req.body;

  if (!nik || !password) {
    return res.status(400).json({ success: false, message: 'NIK dan Password wajib diisi.' });
  }

  try {
    let query = supabase.from('users').select('*, tenants(company_name, license_key, office_lat, office_long)');

    if (!company_license) {
      // Login khusus SUPER_ADMIN tanpa lisensi perusahaan
      query = query.eq('nik', nik).eq('role', 'SUPER_ADMIN');
    } else {
      // Cari user berdasarkan NIK dan pastikan tenant-nya sesuai license key
      const { data: tenantData, error: tenantErr } = await supabase
        .from('tenants')
        .select('id')
        .eq('license_key', company_license)
        .single();

      if (tenantErr || !tenantData) {
        return res.status(404).json({ success: false, message: 'Lisensi perusahaan tidak valid.' });
      }

      query = query.eq('nik', nik).eq('tenant_id', tenantData.id);
    }

    const { data: users, error } = await query;

    if (error || !users || users.length === 0) {
      return res.status(404).json({ success: false, message: 'Kredensial tidak ditemukan.' });
    }

    const user = users[0];

    // Verifikasi Password
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({ success: false, message: 'NIK atau Password salah.' });
    }

    // Buat JWT Token
    const jwtSecret = process.env.JWT_SECRET || 'secret';
    const token = jwt.sign(
      { id: user.id, tenant_id: user.tenant_id, nik: user.nik, role: user.role },
      jwtSecret,
      { expiresIn: '1d' }
    );

    res.status(200).json({
      success: true,
      message: 'Login berhasil.',
      token,
      user: {
        id: user.id,
        tenant_id: user.tenant_id,
        company_name: user.tenants?.company_name || 'System Owner',
        nik: user.nik,
        full_name: user.full_name,
        role: user.role
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 2. ENDPOINT MANAJEMEN TENANT (Khusus SUPER_ADMIN)
// ==========================================
app.post('/api/v1/tenants', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Akses ditolak. Hanya SUPER_ADMIN yang dapat membuat perusahaan baru.'
    });
  }

  const {
    company_name,
    license_key,
    max_users,
    active_until,
    office_lat,
    office_long
  } = req.body;

  if (!company_name || !license_key || !active_until) {
    return res.status(400).json({
      success: false,
      message: 'Nama perusahaan, license_key, dan active_until wajib diisi.'
    });
  }

  try {
    const { data, error } = await supabase
      .from('tenants')
      .insert([
        {
          company_name,
          license_key,
          max_users: max_users || 50,
          active_until,
          office_lat,
          office_long
        }
      ])
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ success: false, message: 'License key sudah digunakan perusahaan lain.' });
      }
      return res.status(400).json({ success: false, message: error.message });
    }

    res.status(201).json({
      success: true,
      message: 'Tenant/Perusahaan baru berhasil dibuat.',
      data
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/v1/tenants', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  try {
    const { data, error } = await supabase.from('tenants').select('*');
    if (error) return res.status(400).json({ success: false, message: error.message });

    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 3. ENDPOINT PROVISIONING USER (Super Admin & Company Admin)
// ==========================================
app.post('/api/v1/employees', authenticateToken, async (req, res) => {
  if (req.user.role !== 'COMPANY_ADMIN' && req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Akses ditolak. Hanya Admin.' });
  }

  const { nik, full_name, initial_password, tenant_id: bodyTenantId, role: bodyRole } = req.body;

  // Jika SUPER_ADMIN, wajib menyertakan tenant_id tujuan di body request. Jika COMPANY_ADMIN, gunakan tenant_id dari token.
  const targetTenantId = req.user.role === 'SUPER_ADMIN' ? bodyTenantId : req.user.tenant_id;

  // SUPER_ADMIN bebas menentukan role (COMPANY_ADMIN / EMPLOYEE). COMPANY_ADMIN hanya bisa membuat EMPLOYEE.
  const targetRole = req.user.role === 'SUPER_ADMIN' && bodyRole ? bodyRole : 'EMPLOYEE';

  if (!nik || !full_name || !initial_password || !targetTenantId) {
    return res.status(400).json({ success: false, message: 'Data pengguna atau tenant_id tidak lengkap.' });
  }

  try {
    const password_hash = await bcrypt.hash(initial_password, 10);

    const { data, error } = await supabase
      .from('users')
      .insert([{ tenant_id: targetTenantId, nik, password_hash, role: targetRole, full_name }])
      .select('id, tenant_id, nik, full_name, role');

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ success: false, message: 'NIK sudah terdaftar di perusahaan ini.' });
      }
      return res.status(400).json({ success: false, message: error.message });
    }

    res.status(201).json({ success: true, message: `Akun ${targetRole} berhasil dibuat.`, data: data[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 4. [CREATE] - Check-In dengan Validasi Geofencing (Lapis 3)
// ==========================================
app.post('/api/v1/attendances/checkin', authenticateToken, async (req, res) => {
  const { lat, long, photo_url } = req.body;
  const { id: user_id, tenant_id, role } = req.user;

  if (role === 'SUPER_ADMIN' || !tenant_id) {
    return res.status(403).json({ success: false, message: 'Akun Super Admin tidak melakukan absensi harian.' });
  }

  if (lat === undefined || long === undefined) {
    return res.status(400).json({ success: false, message: 'Koordinat GPS wajib disertakan.' });
  }

  try {
    const { data: tenant, error: tenantErr } = await supabase
      .from('tenants')
      .select('office_lat, office_long')
      .eq('id', tenant_id)
      .single();

    if (tenantErr || !tenant) {
      return res.status(404).json({ success: false, message: 'Data lokasi kantor tenant tidak ditemukan.' });
    }

    const distance = calculateDistance(lat, long, tenant.office_lat, tenant.office_long);
    const MAX_RADIUS_METERS = 50;

    if (distance > MAX_RADIUS_METERS) {
      return res.status(403).json({
        success: false,
        message: `Gagal Check-In: Anda berada di luar radius kantor (${Math.round(distance)} meter dari titik pusat). Maksimal radius adalah 50 meter.`
      });
    }

    const { data, error } = await supabase
      .from('attendances')
      .insert([
        {
          tenant_id,
          user_id,
          check_in_time: new Date().toISOString(),
          lat,
          long,
          photo_url
        }
      ])
      .select();

    if (error) return res.status(400).json({ success: false, message: error.message });

    res.status(201).json({
      success: true,
      message: 'Berhasil Check-In di dalam area kantor!',
      distance_meters: Math.round(distance),
      data
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
// ==========================================
// 5. [READ] - Mengambil Data Absensi (Terisolasi Tenant)
// ==========================================
app.get('/api/v1/attendances', authenticateToken, async (req, res) => {
  const { tenant_id, role, id: user_id } = req.user;
  try {
    let query = supabase.from('attendances').select('*, users(nik, full_name)');
    if (role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', tenant_id);
    }
    if (role === 'EMPLOYEE') {
      query = query.eq('user_id', user_id);
    }
    const { data, error } = await query;
    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
// ==========================================
// 6. [UPDATE] - Check-Out
// ==========================================
app.put('/api/v1/attendances/checkout/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { tenant_id, role, id: user_id } = req.user;
  try {
    let query = supabase
      .from('attendances')
      .update({ check_out_time: new Date().toISOString() })
      .eq('id', id);
    if (role === 'EMPLOYEE') {
      query = query.eq('user_id', user_id);
    } else if (role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', tenant_id);
    }
    const { data, error } = await query.select();
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) {
      return res.status(404).json({ success: false, message: 'Data absensi tidak ditemukan atau tidak diizinkan.' });
    }
    res.status(200).json({ success: true, message: 'Berhasil Check-Out!', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
// ==========================================
// 7. [DELETE] - Menghapus Data Absensi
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

    const { data, error } = await query.select('id');
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Data absensi tidak ditemukan atau tidak diizinkan.'
      });
    }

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
app.put('/api/v1/auth/change-password', authenticateToken, async (req, res) => {
  const { old_password, new_password } = req.body;
  const userId = req.user.id;

  if (!old_password || !new_password) {
    return res.status(400).json({ success: false, message: 'Password lama dan baru wajib diisi.' });
  }

  try {
    const { data: user, error: fetchErr } = await supabase
      .from('users')
      .select('password_hash')
      .eq('id', userId)
      .single();

    if (fetchErr || !user) {
      return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
    }

    const isMatch = await bcrypt.compare(old_password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Password lama tidak sesuai.' });
    }

    const new_password_hash = await bcrypt.hash(new_password, 10);
    const { error: updateErr } = await supabase
      .from('users')
      .update({ password_hash: new_password_hash })
      .eq('id', userId);

    if (updateErr) return res.status(400).json({ success: false, message: updateErr.message });

    res.status(200).json({ success: true, message: 'Password berhasil diperbarui.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Ambil & Update Profil Sendiri
app.get('/api/v1/profile', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, tenant_id, nik, full_name, role, created_at, tenants(company_name, license_key)')
      .eq('id', req.user.id)
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/v1/profile', authenticateToken, async (req, res) => {
  const { full_name } = req.body;
  if (!full_name) return res.status(400).json({ success: false, message: 'Nama lengkap wajib diisi.' });

  try {
    const { data, error } = await supabase
      .from('users')
      .update({ full_name })
      .eq('id', req.user.id)
      .select('id, nik, full_name, role')
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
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

  try {
    let query = supabase
      .from('users')
      .select('id, tenant_id, nik, full_name, role, created_at')
      .order('created_at', { ascending: false });

    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }

    const { data, error } = await query;
    if (error) return res.status(400).json({ success: false, message: error.message });

    res.status(200).json({ success: true, data });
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
  const { full_name, nik, role, reset_password } = req.body;
  const updatePayload = {};

  if (full_name) updatePayload.full_name = full_name;
  if (nik) updatePayload.nik = nik;
  if (role && ['COMPANY_ADMIN', 'EMPLOYEE'].includes(role)) updatePayload.role = role;
  if (reset_password) {
    updatePayload.password_hash = await bcrypt.hash(reset_password, 10);
  }

  try {
    let query = supabase.from('users').update(updatePayload).eq('id', id);
    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }

    const { data, error } = await query.select('id, nik, full_name, role');
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) return res.status(404).json({ success: false, message: 'Karyawan tidak ditemukan.' });

    res.status(200).json({ success: true, message: 'Data karyawan diperbarui.', data: data[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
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

    const { error } = await query;
    if (error) return res.status(400).json({ success: false, message: error.message });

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
  const { attendance_id, task_title, description } = req.body;
  const tenant_id = req.user.tenant_id;

  if (!attendance_id || !task_title) {
    return res.status(400).json({ success: false, message: 'ID Absensi dan Judul Tugas wajib diisi.' });
  }

  try {
    const { data, error } = await supabase
      .from('work_journals')
      .insert([{
        tenant_id,
        attendance_id,
        task_title,
        description: description || '',
        status: 'PENDING'
      }])
      .select();

    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(201).json({ success: true, message: 'Jurnal kerja berhasil dikirim.', data: data[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. [READ] Ambil Daftar Jurnal Kerja (Otomatis join ke data absensi & nama user)
app.get('/api/v1/journals', authenticateToken, async (req, res) => {
  const { tenant_id, role, id: user_id } = req.user;

  try {
    let query = supabase
      .from('work_journals')
      .select('*, attendances!inner(user_id, check_in_time, users(nik, full_name))')
      .order('created_at', { ascending: false });

    if (role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', tenant_id);
    }

    // Jika karyawan, hanya tampilkan jurnal miliknya sendiri
    if (role === 'EMPLOYEE') {
      query = query.eq('attendances.user_id', user_id);
    }

    const { data, error } = await query;
    if (error) return res.status(400).json({ success: false, message: error.message });

    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. [UPDATE] Persetujuan Jurnal (Approve / Reject oleh Admin Perusahaan)
app.patch('/api/v1/journals/:id/status', authenticateToken, async (req, res) => {
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Hanya Admin yang dapat memverifikasi jurnal.' });
  }

  const { id } = req.params;
  const { status } = req.body; // Nilai harus 'APPROVED' atau 'REJECTED'

  if (!['APPROVED', 'REJECTED', 'PENDING'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status tidak valid (gunakan APPROVED atau REJECTED).' });
  }

  try {
    let query = supabase
      .from('work_journals')
      .update({ status })
      .eq('id', id);

    if (req.user.role !== 'SUPER_ADMIN') {
      query = query.eq('tenant_id', req.user.tenant_id);
    }

    const { data, error } = await query.select();
    if (error) return res.status(400).json({ success: false, message: error.message });
    if (!data || data.length === 0) return res.status(404).json({ success: false, message: 'Jurnal tidak ditemukan.' });

    res.status(200).json({ success: true, message: `Status jurnal diubah menjadi ${status}.`, data: data[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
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
      .select('id, company_name, license_key, max_users, active_until, office_lat, office_long, created_at')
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
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Hanya Admin yang dapat mengubah pengaturan kantor.' });
  }

  const { company_name, office_lat, office_long } = req.body;
  const updateData = {};

  if (company_name) updateData.company_name = company_name;
  if (office_lat !== undefined) updateData.office_lat = office_lat;
  if (office_long !== undefined) updateData.office_long = office_long;

  try {
    const { data, error } = await supabase
      .from('tenants')
      .update(updateData)
      .eq('id', req.user.tenant_id)
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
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
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Akses ditolak.' });
  }

  const { nik } = req.query;
  if (!nik) return res.status(400).json({ success: false, message: 'Parameter pencarian NIK wajib diisi.' });

  try {
    const { data: candidate, error } = await supabase
      .from('users')
      .select('id, nik, full_name, role, tenants(company_name)')
      .eq('nik', nik)
      .single();

    if (error || !candidate) {
      return res.status(404).json({ success: false, message: 'Kandidat dengan NIK tersebut tidak ditemukan.' });
    }

    // Cek apakah sudah ada persetujuan (consent) dari kandidat untuk perusahaan ini
    const { data: consent } = await supabase
      .from('talent_consents')
      .select('id, status, created_at')
      .eq('user_id', candidate.id)
      .eq('requester_tenant_id', req.user.tenant_id)
      .maybeSingle();

    res.status(200).json({
      success: true,
      data: {
        candidate,
        consent_status: consent ? consent.status : 'NOT_REQUESTED',
        consent_id: consent ? consent.id : null
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Ajukan Permintaan Akses Rekam Jejak (Request Consent)
app.post('/api/v1/talents/consent', authenticateToken, async (req, res) => {
  if (req.user.role === 'EMPLOYEE') {
    return res.status(403).json({ success: false, message: 'Hanya Admin yang dapat meminta akses talenta.' });
  }

  const { user_id } = req.body;
  try {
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
    res.status(200).json({ success: true, message: `Permintaan akses data telah di-${status}.`, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 4. Lihat Rekam Jejak Kandidat (Hanya jika status CONSENT === 'APPROVED')
app.get('/api/v1/talents/:userId/portfolio', authenticateToken, async (req, res) => {
  if (req.user.role === 'EMPLOYEE') return res.status(403).json({ success: false, message: 'Akses ditolak.' });

  const { userId } = req.params;
  try {
    const { data: consent } = await supabase
      .from('talent_consents')
      .select('status')
      .eq('user_id', userId)
      .eq('requester_tenant_id', req.user.tenant_id)
      .eq('status', 'APPROVED')
      .maybeSingle();

    if (!consent) {
      return res.status(403).json({ success: false, message: 'Akses ditolak: Belum ada persetujuan (UU PDP) dari kandidat.' });
    }

    const { data: attendances } = await supabase.from('attendances').select('*').eq('user_id', userId);
    const { data: journals } = await supabase
      .from('work_journals')
      .select('*, attendances!inner(user_id)')
      .eq('attendances.user_id', userId)
      .eq('status', 'APPROVED');

    res.status(200).json({
      success: true,
      data: {
        total_attendances: attendances ? attendances.length : 0,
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

  try {
    const { data, error } = await supabase
      .from('tenants')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Daftarkan Perusahaan Baru + Akun Admin Pertamanya Sekaligus
app.post('/api/v1/super/tenants', authenticateToken, async (req, res) => {
  if (req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Khusus Super Admin.' });
  }

  const { company_name, license_key, max_users, active_until, admin_nik, admin_name, admin_password } = req.body;

  try {
    // Langkah A: Buat Tenant
    const { data: newTenant, error: tenantErr } = await supabase
      .from('tenants')
      .insert([{
        company_name,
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
    const password_hash = await bcrypt.hash(admin_password || '123456', 10);
    const { data: newAdmin, error: adminErr } = await supabase
      .from('users')
      .insert([{
        tenant_id: newTenant.id,
        nik: admin_nik,
        full_name: admin_name,
        password_hash,
        role: 'COMPANY_ADMIN'
      }])
      .select('id, nik, full_name, role')
      .single();

    if (adminErr) return res.status(400).json({ success: false, message: 'Tenant dibuat, namun gagal membuat admin: ' + adminErr.message });

    res.status(201).json({
      success: true,
      message: 'Perusahaan dan akun Company Admin berhasil dibuat.',
      data: { tenant: newTenant, admin: newAdmin }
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
  const { active_until, max_users, company_name } = req.body;
  const payload = {};
  if (active_until) payload.active_until = active_until;
  if (max_users) payload.max_users = max_users;
  if (company_name) payload.company_name = company_name;

  try {
    const { data, error } = await supabase
      .from('tenants')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: error.message });
    res.status(200).json({ success: true, message: 'Data lisensi perusahaan diperbarui.', data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// TAHAP 2.D: STATISTIK DASHBOARD (Employee, Admin, & Super Admin)
// =========================================================================

app.get('/api/v1/dashboard/summary', authenticateToken, async (req, res) => {
  const { role, tenant_id, id: user_id } = req.user;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  try {
    if (role === 'SUPER_ADMIN') {
      const { count: totalTenants } = await supabase.from('tenants').select('*', { count: 'exact', head: true });
      const { count: totalUsers } = await supabase.from('users').select('*', { count: 'exact', head: true });
      const { count: todayAttendances } = await supabase
        .from('attendances')
        .select('*', { count: 'exact', head: true })
        .gte('check_in_time', todayStart.toISOString());

      return res.status(200).json({
        success: true,
        data: { totalTenants, totalUsers, todayAttendances }
      });
    }

    if (role === 'COMPANY_ADMIN') {
      const { count: totalEmployees } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenant_id);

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

      return res.status(200).json({
        success: true,
        data: { totalEmployees, presentToday, pendingJournals }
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

    return res.status(200).json({
      success: true,
      data: {
        todayAttendance,
        myTotalAttendances,
        myApprovedJournals
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =========================================================================
// MENJALANKAN SERVER
// =========================================================================
app.listen(PORT, () => {
  console.log(`🚀 Server HadirIn berjalan di http://localhost:${PORT}`);
});
