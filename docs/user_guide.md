# Buku Panduan Pengguna (User Guide) — HadirIn v1.0.0

**Disusun oleh:** Adam Rizky Febrian (`2413020028` — Peran 1: Client / Frontend / UI/UX Specialist)  
**URL Aplikasi Online:** [https://tif2001-afwan-hadir-in.vercel.app/](https://tif2001-afwan-hadir-in.vercel.app/)  
**Platform:** Web React 19 / Progressive Web App (PWA)

Dokumen ini menjadi panduan resmi pengoperasian aplikasi **HadirIn** untuk seluruh tiga peran berbasis *Role-Based Access Control* (**RBAC**): **Karyawan (`EMPLOYEE`)**, **Admin Perusahaan / HRD (`COMPANY_ADMIN`)**, dan **Super Admin Platform (`SUPER_ADMIN`)**.

---

## 1. Memulai & Autentikasi Pengguna

1. Buka aplikasi melalui peramban modern (Chrome, Edge, Safari, atau Firefox) pada alamat produksi `https://tif2001-afwan-hadir-in.vercel.app/`.
2. Pilih mode masuk sesuai peran:
   - **Mode Perusahaan (`EMPLOYEE` & `COMPANY_ADMIN`):** Masukkan **Kode Lisensi Perusahaan (`company_license`)**, **NIK (`nik`)**, dan **Kata Sandi (`password`)**.
   - **Mode Super Admin (`SUPER_ADMIN`):** Pilih tab *Super Admin*, lalu masukkan **NIK / Username (`nik`)** dan **Kata Sandi (`password`)** tanpa kolom `company_license`.
3. Validasi otomatis sisi klien memeriksa kelengkapan kolom dan panjang minimal kata sandi (`>= 6` karakter untuk login, `>= 8` karakter dengan kombinasi huruf dan angka saat ubah kata sandi).
4. Setelah terautentikasi (`POST /api/v1/auth/login`), token sesi **JWT** disimpan secara aman dan seluruh permintaan API berikutnya menyertakan header `Authorization: Bearer <token>`. Apabila sesi kedaluwarsa (`HTTP 401`), sistem otomatis mengembalikan pengguna ke halaman login.
5. Bagi akun baru atau akun yang baru direset sandinya oleh HRD (`must_change_password = true`), modal **Wajib Ganti Kata Sandi (`ForcePassword`)** muncul sebelum pengguna dapat mengakses dasbor.

![Halaman Login Produksi HadirIn di Vercel](screenshots/01_live_production_auth.png)
*Gambar 1.1 Halaman masuk aplikasi HadirIn yang aktif di lingkungan produksi Vercel (`https://tif2001-afwan-hadir-in.vercel.app/`).*

---

## 2. Panduan Peran Karyawan (`EMPLOYEE`)

### 2.1 Dasbor Karyawan (`EmployeeDashboard`)
- Menampilkan ringkasan status kehadiran hari ini (`check_in_time`, `check_out_time`), statistik ketepatan waktu bulanan, dan pintasan cepat menuju modul Presensi serta Jurnal Kerja.

### 2.2 Presensi Masuk & Pulang Berbasis Geofencing (`EmployeePresensi` & `PresensiFlow`)
1. Buka menu **Presensi** dan berikan izin akses **Lokasi GPS** serta **Kamera WebRTC** pada peramban.
2. Sistem membaca koordinat perangkat (`lat`, `long`) dan menghitung jarak ke titik pusat kantor (`tenants.office_lat`, `tenants.office_long`) menggunakan **Rumus Haversine**.
3. **Aturan Geofence:** Tombol **Check-In** hanya dapat diproses apabila posisi berada di dalam radius kantor yang ditetapkan (validasi klien dan server `<= 50 meter` pada `POST /api/v1/attendances/checkin`).
4. Ambil swafoto langsung melalui kamera WebRTC atau pilih berkas foto verifikasi (`JPEG`/`PNG`/`WebP`, maksimal **2 MB**). Berkas dikirim via `multipart/form-data` ke server dan disimpan pada **Supabase Storage** (`attendance-photos`), lalu URL-nya tersimpan di `attendances.photo_url`.
5. Saat jam pulang tiba, tekan tombol **Check-Out** (`PUT /api/v1/attendances/checkout/:id`) setelah mengirim minimal 1 jurnal kerja pada sesi hari yang sama.

![Tampilan Presensi GPS Geofencing Karyawan](screenshots/02_employee_presensi.png)
*Gambar 2.1 Antarmuka presensi berbasis verifikasi koordinat GPS client dan kamera WebRTC pada peran Karyawan (`EMPLOYEE`).*

### 2.3 Jurnal Kerja Harian (`EmployeeJurnal`)
1. Buka menu **Jurnal Kerja**, tekan **Tambah Jurnal**, lalu isi **Judul Tugas (`task_title`)** dan **Deskripsi Pekerjaan (`description`)** yang terhubung ke sesi presensi hari ini (`attendance_id`).
2. Setiap jurnal baru berstatus **`PENDING`** hingga diverifikasi oleh Admin Perusahaan menjadi **`APPROVED`** atau **`REJECTED`**.
3. Jurnal berstatus **`REJECTED`** dapat direvisi langsung oleh karyawan agar kembali masuk antrean verifikasi **`PENDING`**.

![Tampilan Jurnal Kerja Harian Karyawan](screenshots/03_employee_jurnal.png)
*Gambar 2.2 Formulir pencatatan dan daftar status verifikasi Jurnal Kerja Harian pada peran Karyawan.*

### 2.4 Profil & Izin Akses Rekam Jejak Talenta — UU PDP (`EmployeeProfil`)
- Menampilkan informasi akun (`full_name`, `nik`, nama perusahaan) dan daftar permintaan persetujuan rekam jejak kehadiran lintas perusahaan (`talent_consents`).
- Karyawan memegang kendali penuh sesuai **UU No. 27 Tahun 2022 (UU PDP)** untuk menekan tombol **Setujui (`APPROVED`)** atau **Tolak (`REJECTED`)** pada setiap permintaan dari perusahaan perekrut (`requester_tenant_id`).

---

## 3. Panduan Peran Admin Perusahaan / HRD (`COMPANY_ADMIN`)

### 3.1 Dasbor Admin HRD (`AdminDashboard`)
- Menampilkan ringkasan KPI kehadiran harian tenant (hadir tepat waktu, terlambat, total karyawan aktif, jurnal menunggu verifikasi) dan grafik tren kehadiran — seluruh data terisolasi ketat berdasarkan `tenant_id` perusahaan sendiri.

![Dasbor Statistik Kehadiran Admin Perusahaan](screenshots/04_admin_dashboard.png)
*Gambar 3.1 Dasbor KPI kehadiran harian dan grafik tren 14 hari kerja pada peran Admin Perusahaan (`COMPANY_ADMIN`).*

### 3.2 Manajemen Karyawan — CRUD, Pencarian & Paginasi (`AdminKaryawan`)
1. **Tambah Karyawan (`POST /api/v1/employees`):** Tekan tombol **Tambah Karyawan**, isi `nik` (unik dalam 1 tenant), `full_name`, jabatan, dan kata sandi awal (`initial_password`).
2. **Pencarian & Filter:** Gunakan kotak pencarian (*debounced search* 350 ms) berdasarkan nama/NIK serta filter status (`Aktif`/`Nonaktif`) dengan kontrol paginasi *server-side* (`page`, `limit`).
3. **Ubah Data, Reset Sandi & Nonaktifkan:** Perbarui data karyawan, picu reset sandi sementara, atau nonaktifkan akun tanpa menghapus histori presensi sebelumnya.

![Manajemen CRUD Karyawan dengan Pencarian dan Paginasi](screenshots/05_admin_karyawan_crud.png)
*Gambar 3.2 Direktori karyawan dengan fitur tambah/ubah/reset sandi, debounced search, filter status, dan paginasi.*

### 3.3 Rekap Presensi & Bukti Foto Cloud (`AdminRekap`)
- Memantau riwayat `check_in_time`, `check_out_time`, koordinat GPS (`lat`, `long`), dan pratinjau langsung foto swafoto wajah yang dimuat dari **Supabase Storage (`photo_url`)**.

![Rekap Presensi dan Pratinjau Foto Cloud Storage](screenshots/06_admin_rekap_photo.png)
*Gambar 3.3 Rekap presensi multi-tenant dilengkapi pratinjau bukti swafoto dari Cloud Storage.*

### 3.4 Verifikasi Jurnal Kerja (`AdminJurnal`)
- Memeriksa jurnal karyawan berstatus `PENDING` untuk menetapkan status **`APPROVED`** (mendukung *Bulk Approve*) atau **`REJECTED`** disertai catatan perbaikan minimal 5 karakter.

### 3.5 Pencarian Talenta Berbasis UU PDP (`AdminTalenta`)
- Cari kandidat berdasarkan NIK 16 digit; data identitas dan histori tetap disamarkan hingga kandidat memberikan persetujuan **`APPROVED`** pada tabel `talent_consents`.

### 3.6 Pengaturan Kantor & Titik Geofencing (`AdminPengaturan`)
- Mengatur koordinat pusat kantor (`office_lat`, `office_long`), radius geofence (`20–200 m`), serta jam kerja operasional.

---

## 4. Panduan Peran Super Admin Platform (`SUPER_ADMIN`)

### 4.1 Dasbor Platform (`SuperDashboard`)
- Memantau total perusahaan (*tenant*) terdaftar, status masa aktif lisensi (`active_until`), serta kapasitas pengguna (`max_users`) secara agregat lintas tenant.

![Konsol Dasbor Platform Super Admin](screenshots/07_super_dashboard.png)
*Gambar 4.1 Konsol pemantauan tenant, lisensi, dan isolasi basis data pada peran Super Admin Platform (`SUPER_ADMIN`).*

### 4.2 Manajemen Tenant & Lisensi (`SuperTenant`)
1. **Provisioning Tenant Baru (`POST /api/v1/tenants`):** Daftarkan `company_name`, `license_key` unik, kuota `max_users`, batas masa aktif `active_until`, serta koordinat pusat kantor (`office_lat`, `office_long`).
2. **Pembuatan Akun Admin Perusahaan:** Buat akun `COMPANY_ADMIN` pertama untuk tenant terkait (`POST /api/v1/employees` dengan parameter `tenant_id` dan `role: "COMPANY_ADMIN"`).
3. **Perpanjangan Lisensi:** Perbarui masa aktif lisensi tenant (+3, +6, atau +12 bulan).

---

## 5. Penanganan Galat & Dukungan Keandalan

- Aplikasi dilindungi oleh **`SentryErrorBoundary`** (`@sentry/react`). Apabila terjadi kesalahan tak terduga saat *render* antarmuka, pengguna akan melihat layar pemulihan aman dengan tombol **Muat Ulang** tanpa mengalami *blank screen*, sementara laporan *stack trace* terkirim otomatis ke tim pengembang dengan kebijakan privasi `sendDefaultPii: false`.
