import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import supabase from '../config/supabase.js';

const isUserActive = (user) => user.is_active !== false && user.active !== false;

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

export const login = async (req, res) => {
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
      process.env.JWT_SECRET,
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
};

export const changePasswordHandler = async (req, res) => {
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
