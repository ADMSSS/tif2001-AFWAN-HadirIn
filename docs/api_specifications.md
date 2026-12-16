# API Specifications — HadirIn B2B Multi-Tenant (v1.0.0)

Dokumen kontrak RESTful API resmi antara **Frontend (`client/src/services/api.js`)** dan **Backend (`server/server.js`)** untuk platform **HadirIn B2B Multi-Tenant** (Karyawan `EMPLOYEE`, Admin Perusahaan `COMPANY_ADMIN`, dan Super Admin Platform `SUPER_ADMIN`). Seluruh nama kolom dan payload JSON pada dokumen ini diselaraskan penuh dengan skema PostgreSQL pada `docs/database_schema.sql` dan diagram ERD `docs/database_schema.png`.

---

## 1. Konfigurasi Lingkungan & Standar Umum

- **Backend Base URL (Local):** `http://localhost:5000/api/v1`
- **Database & Storage Provider:** Supabase PostgreSQL (5 tabel: `tenants`, `users`, `attendances`, `work_journals`, `talent_consents`) + Supabase Storage (Bucket `attendance-photos`)
- **Autentikasi:** Bearer JWT (`Authorization: Bearer <token>`) bertanda tangan `JWT_SECRET` (HS256, kedaluwarsa 1 hari)
- **Isolasi Data Multi-Tenant:** Seluruh kueri `COMPANY_ADMIN` dan `EMPLOYEE` otomatis dibatasi oleh `tenant_id` dari payload JWT.
- **Standar Pencarian, Filter & Paginasi Server-Side:**
  - Parameter query standar pada endpoint `GET`: `?search=<keyword>&status=<status>&page=1&limit=10`
  - Rumus posisi awal: `Offset = (Page - 1) * Limit`
- **Standar Unggah Media Foto Wajah Presensi:**
  - Menggunakan `multipart/form-data` dengan field `photo` (`multer.memoryStorage()` tanpa penyimpanan disk lokal), validasi ukuran maksimal **2 MB** dan tipe MIME **`image/jpeg`, `image/png`, `image/webp`**, lalu URL publik disimpan pada kolom `attendances.photo_url`.

---

## 2. Daftar Lengkap Endpoint RESTful API

### 2.1 Modul Autentikasi & Profil
| Method | Endpoint | Peran | Kolom DB Terkait | Deskripsi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/login` | Publik | `users`, `tenants` | Login menggunakan `company_license` + `nik` + `password` (atau tanpa `company_license` untuk `SUPER_ADMIN`). Memverifikasi `users.password_hash` via `bcrypt`. |
| `PUT` | `/api/v1/auth/change-password` | Semua Role | `users` | Memperbarui `password_hash` setelah verifikasi sandi lama. |
| `GET` / `PUT` | `/api/v1/profile` | `EMPLOYEE`, `COMPANY_ADMIN` | `users`, `tenants` | Mengambil dan memperbarui informasi profil (`full_name`, `nik`). |

### 2.2 Modul Manajemen Tenant (`SUPER_ADMIN`)
| Method | Endpoint | Peran | Kolom DB Terkait | Deskripsi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/tenants` | `SUPER_ADMIN` | `tenants` | Mendaftarkan perusahaan baru (`company_name`, `license_key`, `max_users`, `active_until`, `office_lat`, `office_long`). |
| `GET` | `/api/v1/tenants` | `SUPER_ADMIN` | `tenants` | Mengambil seluruh daftar tenant terdaftar (mendukung pencarian & paginasi). |
| `PATCH` | `/api/v1/super/tenants/:id/extend` | `SUPER_ADMIN` | `tenants` | Memperpanjang kolom `active_until` masa aktif lisensi perusahaan. |

### 2.3 Modul Manajemen Karyawan & Pengaturan Kantor
| Method | Endpoint | Peran | Kolom DB Terkait | Deskripsi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/employees` | `COMPANY_ADMIN`, `SUPER_ADMIN` | `users` | Membuat akun pengguna baru (`tenant_id`, `nik`, `full_name`, `role`, `password_hash` hasil `bcrypt.hash(initial_password, 10)`). Menolak duplikat `UNIQUE(tenant_id, nik)` dengan HTTP `400`. |
| `GET` | `/api/v1/employees` | `COMPANY_ADMIN` | `users` | Direktori karyawan per `tenant_id` dengan `?search=&status=&page=1&limit=10`. |
| `PUT` / `PATCH` | `/api/v1/employees/:id` | `COMPANY_ADMIN` | `users` | Memperbarui data karyawan, reset sandi, atau aktivasi/nonaktivasi akun. |
| `GET` / `PUT` | `/api/v1/tenant/settings` | `COMPANY_ADMIN` | `tenants` | Mengambil dan memperbarui `office_lat`, `office_long`, radius geofence, serta jam kerja. |

### 2.4 Modul Presensi Geofencing GPS & Foto Wajah
| Method | Endpoint | Peran | Kolom DB Terkait | Deskripsi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/attendances/checkin` (alias `/api/v1/attendances/checkin`) | `EMPLOYEE`, `COMPANY_ADMIN` | `attendances`, `tenants` | Validasi jarak Haversine `(lat, long)` terhadap `(tenants.office_lat, tenants.office_long)` maksimal 50 meter, menyimpan `check_in_time`, `lat`, `long`, `photo_url`. |
| `GET` | `/api/attendances` (alias `/api/v1/attendances`) | Semua Role | `attendances`, `users` | Mengambil riwayat presensi terisolasi `tenant_id` (dan `user_id` untuk `EMPLOYEE`) dengan indeks `idx_attendances_tenant_date`. |
| `PUT` | `/api/attendances/checkout/:id` | `EMPLOYEE`, `COMPANY_ADMIN` | `attendances` | Memperbarui kolom `check_out_time` pada sesi presensi aktif. |
| `DELETE` | `/api/attendances/:id` | `COMPANY_ADMIN`, `SUPER_ADMIN` | `attendances` | Menghapus catatan presensi tertentu dalam cakupan tenant. |

### 2.5 Modul Jurnal Kerja Harian & Persetujuan Talenta (UU PDP)
| Method | Endpoint | Peran | Kolom DB Terkait | Deskripsi |
| :--- | :--- | :--- | :--- | :--- |
| `POST` / `GET` | `/api/v1/journals` | `EMPLOYEE`, `COMPANY_ADMIN` | `work_journals` | Mencatat dan mengambil jurnal kerja harian (`tenant_id`, `attendance_id`, `task_title`, `description`, `status`). |
| `PUT` / `PATCH` | `/api/v1/journals/:id/status` | `COMPANY_ADMIN` | `work_journals` | Verifikasi status jurnal (`PENDING` -> `APPROVED` / `REJECTED`) dan persetujuan massal (`PATCH /api/v1/journals/bulk-approve`). |
| `POST` | `/api/v1/talents/consent` | `COMPANY_ADMIN` | `talent_consents` | Mengajukan izin akses rekam jejak karyawan (`user_id`, `requester_tenant_id`, `status: 'PENDING'`). |
| `GET` / `PATCH` | `/api/v1/talents/consent/:id` | `EMPLOYEE` | `talent_consents` | Karyawan menyetujui (`APPROVED`) atau menolak (`REJECTED`) akses data sesuai UU PDP. |
| `GET` | `/api/v1/dashboard/summary` | Semua Role | Agregat 5 tabel | Statistik ringkasan KPI dasbor per peran dan tenant. |

---

## 3. Contoh Payload Request & Response JSON (Selaras `docs/database_schema.sql`)

### 3.1 Login Pengguna (`POST /api/v1/auth/login`)
- **Endpoint:** `POST /api/v1/auth/login`
- **Akses:** Publik (Tidak memerlukan token)
- **Headers:** `Content-Type: application/json`
- **Request Body:**
```json
{
  "company_license": "LIC-AFWAN-2026",
  "nik": "3506012413020028",
  "password": "Password123!"
}
```
- **Response Sukses (`200 OK`):**
```json
{
  "success": true,
  "message": "Login berhasil.",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.<payload>.<signature>",
  "user": {
    "id": "8a1f3c20-4b11-4d7f-9e0a-7c9f20c41d11",
    "tenant_id": "2c5e9b10-1a23-4f88-8b42-9a1d52f10a01",
    "company_name": "PT AFWAN Teknologi Kediri",
    "nik": "3506012413020028",
    "full_name": "Adam Rizky Febrian",
    "role": "COMPANY_ADMIN"
  }
}
```
- **Response Galat (`401 Unauthorized`):**
```json
{
  "success": false,
  "message": "NIK atau Password salah."
}
```
- **Response Galat (`400 Bad Request`):**
```json
{
  "success": false,
  "message": "NIK dan Password wajib diisi."
}
```

### 3.2 `POST /api/attendances/checkin`
**Request JSON / Multipart Fields:**
```json
{
  "lat": -7.81658200,
  "long": 112.01142800,
  "photo_url": "https://<project>.supabase.co/storage/v1/object/public/attendance-photos/checkin-20261212.jpg"
}
```
**Response JSON (`201 Created`):**
```json
{
  "success": true,
  "message": "Berhasil Check-In di dalam area kantor!",
  "distance_meters": 14,
  "data": [
    {
      "id": "f4c910aa-7e20-42c1-b811-5a40219c0f32",
      "tenant_id": "2c5e9b10-1a23-4f88-8b42-9a1d52f10a01",
      "user_id": "8a1f3c20-4b11-4d7f-9e0a-7c9f20c41d11",
      "check_in_time": "2026-12-12T01:05:14.000Z",
      "check_out_time": null,
      "lat": -7.816582,
      "long": 112.011428,
      "photo_url": "https://<project>.supabase.co/storage/v1/object/public/attendance-photos/checkin-20261212.jpg"
    }
  ]
}
```
**Response Galat Geofence (`403 Forbidden`):**
```json
{
  "success": false,
  "message": "Gagal Check-In: Anda berada di luar radius kantor (182 meter dari titik pusat). Maksimal radius adalah 50 meter."
}
```

### 3.3 `POST /api/v1/journals` & `PATCH /api/v1/talents/consent/:id`
**Request `POST /api/v1/journals`:**
```json
{
  "attendance_id": "f4c910aa-7e20-42c1-b811-5a40219c0f32",
  "task_title": "Finalisasi Dokumentasi User Guide & Verifikasi Responsif PWA",
  "description": "Menyelaraskan panduan 3 peran RBAC dengan endpoint API v1.0.0."
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "id": "a72d44e1-91b0-4c9a-902f-10f43898ba90",
    "tenant_id": "2c5e9b10-1a23-4f88-8b42-9a1d52f10a01",
    "attendance_id": "f4c910aa-7e20-42c1-b811-5a40219c0f32",
    "task_title": "Finalisasi Dokumentasi User Guide & Verifikasi Responsif PWA",
    "description": "Menyelaraskan panduan 3 peran RBAC dengan endpoint API v1.0.0.",
    "status": "PENDING",
    "created_at": "2026-12-12T08:15:00.000Z"
  }
}
```
**Request `PATCH /api/v1/talents/consent/:id`:**
```json
{
  "status": "APPROVED"
}
```
**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "d91032c1-5e22-4f90-a711-23e847b60a44",
    "user_id": "8a1f3c20-4b11-4d7f-9e0a-7c9f20c41d11",
    "requester_tenant_id": "7b2a11c0-3d84-4a19-9c22-4f1029a8d3e2",
    "status": "APPROVED",
    "created_at": "2026-12-12T09:00:00.000Z"
  }
}
```
