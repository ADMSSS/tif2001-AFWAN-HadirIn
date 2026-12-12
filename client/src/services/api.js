import axios from 'axios';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB sesuai standar Sprint 2 Bagian 1.2
export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Validasi ukuran (maks 2 MB) dan tipe MIME (image/jpeg, image/png, image/webp)
 * untuk foto wajah presensi kamera WebRTC sebelum diunggah ke Cloud Storage.
 */
export function validatePhotoDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { ok: false, error: 'Berkas foto tidak ditemukan.' };
  }
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { ok: false, error: 'Format data foto tidak valid.' };
  }
  const mime = match[1].toLowerCase();
  const base64Body = match[2];
  if (!ALLOWED_MIME_TYPES.includes(mime)) {
    return {
      ok: false,
      error:
        'Tipe berkas ditolak. Hanya menerima image/jpeg, image/png, atau image/webp.',
    };
  }
  const byteSize = Math.ceil((base64Body.length * 3) / 4);
  if (byteSize > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'Ukuran berkas melebihi batas maksimal 2 MB.',
    };
  }
  return { ok: true, mime, byteSize };
}

/**
 * Konversi Data URL hasil tangkapan kamera WebRTC menjadi Blob/File
 * untuk dikirim via HTTP Multipart/Form-Data (sesuai arsitektur Multer MemoryStorage -> Supabase Storage).
 */
export function dataUrlToBlob(dataUrl) {
  const check = validatePhotoDataUrl(dataUrl);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const [, base64Data] = dataUrl.split(',');
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    blob: new Blob([bytes], { type: check.mime }),
    mime: check.mime,
    ext: check.mime === 'image/png' ? 'png' : check.mime === 'image/webp' ? 'webp' : 'jpg',
  };
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 12000,
});

api.interceptors.request.use((config) => {
  const token =
    localStorage.getItem('token') || localStorage.getItem('hadirin_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url || '');
    if (status === 401 && !reqUrl.includes('/auth/login')) {
      localStorage.removeItem('token');
      localStorage.removeItem('hadirin_token');
      localStorage.removeItem('user');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('hadirin:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

export const authService = {
  /**
   * Login Karyawan & Admin Perusahaan (Multi-Tenant B2B)
   * Mengirimkan company_code & company_license agar kompatibel dengan kontrak backend.
   */
  loginTenant: async ({ companyCode, nik, password }) => {
    const cleanCode = companyCode.trim().toUpperCase();
    const response = await api.post('/auth/login', {
      company_code: cleanCode,
      company_license: cleanCode,
      nik: nik.trim(),
      password,
    });
    const userObj = response.data?.user || response.data?.data || {};
    if (response.data?.token) {
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('hadirin_token', response.data.token);
      localStorage.setItem('user', JSON.stringify(userObj));
    }
    return response.data;
  },

  /**
   * Login Khusus Super Admin Platform (tanpa company_license)
   */
  loginSuperAdmin: async ({ username, password }) => {
    const cleanId = username.trim();
    const response = await api.post('/auth/login', {
      username: cleanId,
      nik: cleanId,
      password,
    });
    const userObj = response.data?.user || response.data?.data || {
      role: 'SUPER_ADMIN',
    };
    if (response.data?.token) {
      localStorage.setItem('token', response.data.token);
      localStorage.setItem('hadirin_token', response.data.token);
      localStorage.setItem('user', JSON.stringify(userObj));
    }
    return response.data;
  },

  changePassword: async ({ oldPassword, newPassword }) => {
    const response = await api.put('/auth/change-password', {
      old_password: oldPassword,
      new_password: newPassword,
    });
    return response.data;
  },

  getProfile: async () => {
    const response = await api.get('/profile');
    return response.data;
  },

  updateProfile: async ({ fullName }) => {
    const response = await api.put('/profile', { full_name: fullName });
    return response.data;
  },

  logout: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('hadirin_token');
    localStorage.removeItem('user');
  },

  getCurrentUser: () => {
    const user = localStorage.getItem('user');
    return user ? JSON.parse(user) : null;
  },
};

export const attendanceService = {
  /**
   * Presensi Masuk dengan unggah foto wajah melalui HTTP Multipart/Form-Data
   * (POST /api/v1/attendances/checkin)
   */
  checkIn: async ({ lat, lng, distance, accuracy, photo }) => {
    const { blob, ext } = dataUrlToBlob(photo);
    const formData = new FormData();
    formData.append('lat', String(lat));
    formData.append('long', String(lng));
    formData.append('distance_m', String(distance));
    formData.append('accuracy_m', String(accuracy));
    formData.append('photo', blob, `checkin-${Date.now()}.${ext}`);

    const response = await api.post('/attendances/checkin', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  /**
   * Presensi Pulang dengan koordinat GPS dan foto wajah opsional via Multipart/Form-Data
   * (PUT /api/v1/attendances/checkout/:id)
   */
  checkOut: async ({ attendanceId, lat, lng, distance, accuracy, photo }) => {
    const targetUrl = attendanceId
      ? `/attendances/checkout/${attendanceId}`
      : '/attendances/checkout';

    if (photo) {
      const { blob, ext } = dataUrlToBlob(photo);
      const formData = new FormData();
      if (lat !== undefined) formData.append('lat', String(lat));
      if (lng !== undefined) formData.append('long', String(lng));
      if (distance !== undefined) formData.append('distance_m', String(distance));
      if (accuracy !== undefined) formData.append('accuracy_m', String(accuracy));
      formData.append('photo', blob, `checkout-${Date.now()}.${ext}`);

      const response = await api.put(targetUrl, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    }

    const response = await api.put(targetUrl, {
      lat,
      long: lng,
      distance_m: distance,
      accuracy_m: accuracy,
    });
    return response.data;
  },

  getAttendances: async ({
    search = '',
    status = '',
    userId = '',
    from = '',
    to = '',
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await api.get('/attendances', {
      params: { search, status, user_id: userId, from, to, page, limit },
    });
    return response.data;
  },

  deleteAttendance: async (attendanceId) => {
    const response = await api.delete(`/attendances/${attendanceId}`);
    return response.data;
  },
};

export const journalService = {
  createJournal: async ({
    attendanceId,
    title,
    description,
    minutes,
    status,
  }) => {
    const response = await api.post('/journals', {
      attendance_id: attendanceId,
      task_title: title,
      description,
      duration_minutes: minutes,
      task_status: status,
    });
    return response.data;
  },

  updateJournal: async (journalId, { title, description, minutes, status }) => {
    const response = await api.put(`/journals/${journalId}`, {
      task_title: title,
      description,
      duration_minutes: minutes,
      task_status: status,
    });
    return response.data;
  },

  getJournals: async ({
    search = '',
    status = '',
    userId = '',
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await api.get('/journals', {
      params: { search, status, user_id: userId, page, limit },
    });
    return response.data;
  },

  reviewJournal: async (journalId, { decision, note }) => {
    const response = await api.patch(`/journals/${journalId}/status`, {
      status: decision === 'disetujui' ? 'APPROVED' : 'REJECTED',
      admin_note: note,
    });
    return response.data;
  },

  bulkApproveJournals: async (journalIds, status = 'APPROVED') => {
    const response = await api.patch('/journals/bulk-approve', {
      journal_ids: journalIds,
      status,
    });
    return response.data;
  },
};

export const employeeService = {
  getEmployees: async ({
    search = '',
    status = '',
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await api.get('/employees', {
      params: { search, status, page, limit },
    });
    return response.data;
  },

  createEmployee: async ({ nik, fullName, position, initialPassword }) => {
    const response = await api.post('/employees', {
      nik,
      full_name: fullName,
      position,
      initial_password: initialPassword,
    });
    return response.data;
  },

  updateEmployee: async (userId, { fullName, nik, position, department }) => {
    const response = await api.put(`/employees/${userId}`, {
      ...(fullName !== undefined ? { full_name: fullName } : {}),
      ...(nik !== undefined ? { nik } : {}),
      ...(position !== undefined ? { position } : {}),
      ...(department !== undefined ? { department } : {}),
    });
    return response.data;
  },

  deleteEmployee: async (userId) => {
    const response = await api.delete(`/employees/${userId}`);
    return response.data;
  },

  resetPassword: async (userId) => {
    const response = await api.post(`/employees/${userId}/reset-password`);
    return response.data;
  },

  setUserActive: async (userId, active) => {
    const response = await api.patch(`/employees/${userId}/status`, {
      is_active: active,
      active,
    });
    return response.data;
  },
};

export const tenantService = {
  getSettings: async () => {
    const response = await api.get('/tenant/settings');
    return response.data;
  },

  updateSettings: async ({
    companyName,
    address,
    lat,
    lng,
    radius,
    workStart,
    workEnd,
    graceMin,
  }) => {
    const response = await api.put('/tenant/settings', {
      company_name: companyName,
      address,
      office_lat: lat,
      office_long: lng,
      geofence_radius: radius,
      work_start: workStart,
      work_end: workEnd,
      grace_min: graceMin,
    });
    return response.data;
  },

  getSuperTenants: async ({
    search = '',
    status = '',
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await api.get('/super/tenants', {
      params: { search, status, page, limit },
    });
    return response.data;
  },

  createSuperTenant: async (payload) => {
    const response = await api.post('/super/tenants', payload);
    return response.data;
  },

  updateSuperTenant: async (tenantId, patch) => {
    const response = await api.put(`/super/tenants/${tenantId}`, patch);
    return response.data;
  },

  extendLicense: async (tenantId, months, maxUsers) => {
    const response = await api.patch(`/super/tenants/${tenantId}/extend`, {
      months,
      ...(maxUsers !== undefined ? { max_users: maxUsers } : {}),
    });
    return response.data;
  },

  setSuperTenantStatus: async (tenantId, suspended) => {
    const response = await api.patch(`/super/tenants/${tenantId}/status`, {
      suspended,
    });
    return response.data;
  },
};

export const talentService = {
  searchByNik: async (nik) => {
    const response = await api.get('/talents/search', { params: { nik } });
    return response.data;
  },

  requestConsent: async (userId) => {
    const response = await api.post('/talents/consent', { user_id: userId });
    return response.data;
  },

  getMyConsents: async () => {
    const response = await api.get('/talents/my-consents');
    return response.data;
  },

  respondConsent: async (consentId, approved) => {
    const response = await api.patch(`/talents/consent/${consentId}`, {
      status: approved ? 'APPROVED' : 'REJECTED',
    });
    return response.data;
  },

  getPortfolio: async (userId) => {
    const response = await api.get(`/talents/${userId}/portfolio`);
    return response.data;
  },
};

export const auditService = {
  getAuditLogs: async ({ page = 1, limit = 20 } = {}) => {
    const response = await api.get('/audit-logs', { params: { page, limit } });
    return response.data;
  },
};

export const dashboardService = {
  getSummary: async () => {
    const response = await api.get('/dashboard/summary');
    return response.data;
  },
};

export default api;
