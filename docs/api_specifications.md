# API Specifications — HadirIn B2B Multi-Tenant (v1)

Dokumen kontrak REST API resmi antara **Frontend (`client/src/services/api.js`)** dan **Backend (`server/server.js`)** untuk platform **HadirIn B2B Multi-Tenant** (Karyawan, Admin Perusahaan/HRD, dan Super Admin Platform).

---

## 1. Konfigurasi Lingkungan & Standar Umum

- **Backend Base URL (Local):** `http://localhost:5000/api/v1`
- **Database & Storage Provider:** Supabase PostgreSQL + Supabase Storage (Bucket `attendance-photos`)
- **Autentikasi:** Bearer JWT (`Authorization: Bearer <token>`)
- **Isolasi Data Multi-Tenant:** Seluruh kueri non-Super Admin otomatis dibatasi oleh `tenant_id` dari payload JWT.
- **Standar Pencarian, Filter & Paginasi Server-Side (Sprint 2):**
  - Parameter query standar pada endpoint `GET` daftar data: `?search=<keyword>&status=<status>&page=1&limit=10`
  - Rumus posisi awal: `Offset = (Page - 1) * Limit`
  - Metadata respons paginasi wajib:
    ```json
    {
      "success": true,
      "data": [],
      "pagination": {
        "totalRows": 42,
        "totalPages": 5,
        "currentPage": 1,
        "limit": 10
      }
    }
    ```
- **Standar Unggah Media Foto Wajah Presensi (Zero-Cost Cloud Storage):**
  - Menggunakan `HTTP multipart/form-data` (`FormData`) dengan field berkas `photo`.
  - Backend menggunakan `multer.memoryStorage()` (tanpa folder lokal `uploads/`), lalu mengunggah buffer ke Supabase Storage Bucket `attendance-photos` dan menyimpan URL publik pada kolom `photo_url`.
  - Validasi wajib (klien & server): ukuran maksimal **2 MB (`2 * 1024 * 1024` bytes)** dan tipe MIME **`image/jpeg`, `image/png`, `image/webp`**.

---

## 2. Modul Autentikasi & Profil

| Method | Endpoint | Peran | Deskripsi & Payload Utama |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Publik | Login Karyawan/Admin (`company_code`/`company_license`, `nik`, `password`) atau Super Admin (`username`/`nik`, `password` tanpa `company_license`). Mengembalikan JWT `token` dan objek `user` (`id`, `tenant_id`, `nik`, `full_name`, `role`, `position`, `must_change_password`). |
| `PUT` | `/auth/change-password` | Semua Role | Mengganti kata sandi (`old_password`, `new_password`) dan mengubah `must_change_password = false` (untuk modal `ForcePassword`). |
| `GET` | `/profile` | Karyawan / Admin | Mengambil profil akun aktif beserta rekam jejak kerja lintas perusahaan berdasarkan NIK yang sama. |
| `PUT` | `/profile` | Karyawan / Admin | Memperbarui profil dasar (`full_name`). |

---

## 3. Modul Presensi Geofence GPS & Kamera Wajah WebRTC

| Method | Endpoint | Peran | Deskripsi & Payload Utama |
| :--- | :--- | :--- | :--- |
| `POST` | `/attendances/checkin` | Karyawan / Admin | `multipart/form-data`: `lat`, `long`, `distance_m`, `accuracy_m`, `photo` (maks. 2 MB). Server memvalidasi jarak Haversine `<= tenants.geofence_radius`, mengunggah foto wajah ke Supabase Storage, dan menyimpan `photo_url` + `status` (`tepat`/`terlambat`). |
| `PUT` | `/attendances/checkout/:id` | Karyawan / Admin | `multipart/form-data` / JSON: `lat`, `long`, `distance_m`, `accuracy_m`, `photo` (opsional). Memvalidasi geofence GPS, jam pulang `>= work_end`, dan syarat minimal 1 jurnal kerja pada hari yang sama. |
| `GET` | `/attendances` | Semua Role | Rekap presensi terisolasi tenant dengan `?search=&status=&user_id=&from=&to=&page=1&limit=10` dan metadata paginasi. |

---

## 4. Modul Jurnal Kerja Harian

| Method | Endpoint | Peran | Deskripsi & Payload Utama |
| :--- | :--- | :--- | :--- |
| `POST` | `/journals` | Karyawan | Mengirim jurnal harian (`attendance_id`, `task_title`, `description`, `duration_minutes`, `task_status`). |
| `GET` | `/journals` | Karyawan / Admin | Daftar jurnal dengan `?search=&status=&user_id=&page=1&limit=10`. |
| `PUT` | `/journals/:id` | Karyawan | Merevisi jurnal berstatus `REJECTED` agar kembali ke `PENDING` (ditolak jika sudah `APPROVED`). |
| `PATCH` | `/journals/:id/status` | Admin | Verifikasi jurnal (`status`: `APPROVED`/`REJECTED`, `admin_note` wajib min. 5 karakter saat `REJECTED`). |
| `PATCH` | `/journals/bulk-approve` | Admin | Persetujuan massal jurnal (`journal_ids: [...]`). |

---

## 5. Modul Manajemen Karyawan, Kantor & Audit Trail (Admin HRD)

| Method | Endpoint | Peran | Deskripsi & Payload Utama |
| :--- | :--- | :--- | :--- |
| `GET` | `/employees` | Admin | Direktori karyawan dengan `?search=&status=&page=1&limit=10`. |
| `POST` | `/employees` | Admin / Super | Mendaftarkan karyawan baru (`nik`, `full_name`, `position`, `initial_password`), memeriksa kuota `max_users`, dan menetapkan `must_change_password = true`. |
| `POST` | `/employees/:id/reset-password` | Admin | Mereset sandi sementara karyawan, menetapkan `must_change_password = true`, dan mencatat ke `audit_logs`. |
| `PATCH` | `/employees/:id/status` | Admin | Mengaktifkan / menonaktifkan akun (`active: true/false`) tanpa menghapus riwayat presensi. |
| `GET` | `/tenant/settings` | Admin / Karyawan | Mengambil pengaturan kantor aktif (`address`, `office_lat`, `office_long`, `geofence_radius`, `work_start`, `work_end`, `grace_min`). |
| `PUT` | `/tenant/settings` | Admin | Menyimpan perubahan koordinat GPS, radius geofence (`20–200 m`), dan jam kerja operasional (tanpa QR & tanpa IP jaringan). |
| `GET` | `/audit-logs` | Admin | Log jejak audit *append-only* per `tenant_id` (`?page=1&limit=20`). |

---

## 6. Modul Pencarian Talenta (UU PDP) & Konsol Super Admin

| Method | Endpoint | Peran | Deskripsi & Payload Utama |
| :--- | :--- | :--- | :--- |
| `GET` | `/talents/search` | Admin | Mencari kandidat lintas perusahaan berdasarkan `?nik=16digit` (menyamarkan identitas sebelum `APPROVED`). |
| `POST` | `/talents/consent` | Admin | Mengajukan permintaan izin akses rekam jejak (`user_id`). |
| `GET` | `/talents/my-consents` | Karyawan | Melihat daftar permintaan akses data dari perusahaan lain di halaman Profil. |
| `PATCH` | `/talents/consent/:id` | Karyawan | Menyetujui / menolak permintaan akses (`status`: `APPROVED`/`REJECTED`). |
| `GET` | `/talents/:userId/portfolio` | Admin | Melihat agregat kehadiran lintas perusahaan (hanya terbuka jika status persetujuan `APPROVED`). |
| `GET` / `POST` / `PUT` | `/super/tenants` | Super Admin | Daftar tenant (dengan `search`, `status`, paginasi), provisioning tenant + admin pertama, dan pembaruan lisensi / status `suspended`. |
| `PATCH` | `/super/tenants/:id/extend` | Super Admin | Perpanjangan masa aktif lisensi (`months`: `3`, `6`, atau `12`). |
| `GET` | `/dashboard/summary` | Semua Role | Ringkasan KPI dasbor, tren 14 hari kerja terakhir, peringkat 30 hari, serta metrik isolasi multi-tenant. |
