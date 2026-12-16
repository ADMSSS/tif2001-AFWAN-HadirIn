# HadirIn — Sistem Presensi Digital Berbasis Geofencing Multi-Tenant (v1.0.0)

[![CI Pipeline](https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/actions/workflows/ci.yml/badge.svg)](https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/actions/workflows/ci.yml)
[![CD Pipeline](https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/actions/workflows/cd.yml/badge.svg)](https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/actions/workflows/cd.yml)
[![Release Version](https://img.shields.io/badge/release-v1.0.0-1E3A5F)](https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F766E.svg)](LICENSE)

**HadirIn** adalah aplikasi *Progressive Web App* (PWA) presensi digital B2B *multi-tenant* yang dirancang untuk mencegah manipulasi kehadiran melalui validasi berlapis: isolasi data antar-perusahaan (`tenant_id`), autentikasi JWT + *bcrypt*, validasi radius kantor berbasis **Geofencing GPS (Rumus Haversine)**, swafoto kamera WebRTC (unggahan ke Cloud Storage tanpa disk lokal), pencatatan jurnal kerja harian, serta pertukaran rekam jejak talenta berbasis persetujuan karyawan sesuai **UU No. 27 Tahun 2022 (UU PDP)**.

- **URL Aplikasi Produksi (Live Vercel):** [https://tif2001-afwan-hadir-in.vercel.app/](https://tif2001-afwan-hadir-in.vercel.app/)
- **Halaman Rilis (GitHub Releases `v1.0.0`):** [https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/releases](https://github.com/ADMSSS/tif2001-AFWAN-HadirIn/releases)
- **Papan Kanban GitHub Projects:** [Sprint Board - HadirIn](https://github.com/users/ADMSSS/projects/7)
- **Mata Kuliah:** Software Development (`TIF2001`) — Program Studi Teknik Informatika, Universitas Nusantara PGRI Kediri
- **Dosen Pengampu:** Daniel Swanjaya, M.Kom.

---

## Pratinjau Antarmuka Produksi (*UI Preview*)

### Halaman Autentikasi Produksi Aktif (Vercel Live)
![Halaman Login Produksi HadirIn di Vercel](docs/screenshots/01_live_production_auth.png)

### Pratinjau Modul Lintas Peran (Karyawan & Admin Perusahaan)
![Pratinjau Antarmuka Aplikasi HadirIn](docs/screenshots/00_ui_preview_grid.png)

---

## Arsitektur Sistem (Zero-Cost Cloud Infrastructure — Rp 0/Bulan)

![Arsitektur Final Sistem HadirIn](docs/system_architecture.png)

| Lapisan | Teknologi & Platform | Biaya |
| :--- | :--- | :--- |
| **Client Web / PWA** | React 19, Vite 8, Tailwind CSS, `@sentry/react`, Vitest — Hosting **Vercel Free Tier** | Rp 0 |
| **Backend REST API** | Node.js, Express.js, JWT (HS256), `bcrypt`, `multer` (`memoryStorage`) — Hosting **Render Free Tier** | Rp 0 |
| **Cloud Database & Storage** | **Supabase** PostgreSQL (5 tabel relasional terisolasi `tenant_id`) & Bucket `attendance-photos` | Rp 0 |
| **CI/CD & DevSecOps** | **GitHub Actions** (`ci.yml`, `cd.yml`), Branch Protection, GitHub Secrets, Secret Scanning, Dependabot | Rp 0 |
| **Error Monitoring** | **Sentry.io Developer Plan** (`zendbound.sentry.io`, proyek `hadirin-client`, `sendDefaultPii: false`) | Rp 0 |

---

## Tim Pengembang — Kelompok 02 (AFWAN)

| No | Nama Lengkap | NPM | Peran dalam Tim | Folder Tanggung Jawab | Akun GitHub |
| :---: | :--- | :---: | :--- | :--- | :---: |
| 1 | **Adam Rizky Febrian** | `2413020028` | Client / Frontend / UI/UX Specialist (Peran 1) | `client/`, `docs/user_guide.md`, `docs/ui_*.md` | `@ADMSSS` |
| 2 | **M. Fahmi Dzul Fikar** | `2413020119` | Backend & Database Engineer (Peran 2) | `server/`, `docs/database_schema.*`, `docs/api_specifications.md` | `@fahmidzulfikar21` |
| 3 | **Mohammad Wildan Abdurrahman** | `2413020120` | QA, DevOps & Integration Specialist (Peran 3) | `.github/`, `CHANGELOG.md`, keamanan & QA | `@wildanabd` |

---

## Dokumentasi Teknis Lengkap

- **[Buku Panduan Pengguna (`docs/user_guide.md`)](docs/user_guide.md)** — Alur pemakaian lengkap untuk `EMPLOYEE`, `COMPANY_ADMIN`, dan `SUPER_ADMIN`.
- **[Spesifikasi RESTful API (`docs/api_specifications.md`)](docs/api_specifications.md)** — Daftar endpoint, autentikasi Bearer JWT, serta contoh *Request/Response JSON*.
- **[Skema Basis Data SQL (`docs/database_schema.sql`)](docs/database_schema.sql)** & **[Diagram ERD Final (`docs/database_schema.png`)](docs/database_schema.png)** — 5 tabel relasional PostgreSQL (`tenants`, `users`, `attendances`, `work_journals`, `talent_consents`).
- **[Catatan Perubahan & Rilis (`CHANGELOG.md`)](CHANGELOG.md)** — Riwayat perubahan sesuai standar *Keep a Changelog* & *Semantic Versioning* (`v1.0.0`).

---

## Panduan Instalasi & Menjalankan di Komputer Lokal

### Prasyarat
- **Node.js** `>= 20.x` dan **npm** `>= 10.x`
- Akun proyek **Supabase** (PostgreSQL + Storage Bucket `attendance-photos`) dan **Sentry** (opsional untuk telemetri lokal)

### 1. Kloning Repositori
```bash
git clone https://github.com/ADMSSS/tif2001-AFWAN-HadirIn.git
cd tif2001-AFWAN-HadirIn
```

### 2. Menjalankan Backend (`server/`)
```bash
cd server
npm install
cp .env.example .env
# Isi nilai rahasia pada server/.env (JANGAN pernah commit file .env ke Git):
# PORT=5000
# SUPABASE_URL=<URL proyek Supabase Anda>
# SUPABASE_ANON_KEY=<Anon Key Supabase Anda>
# JWT_SECRET=<Kunci acak minimal 32 karakter>
npm start        # atau: npm run dev (dengan nodemon)
```
Jalankan skrip `docs/database_schema.sql` pada SQL Editor Supabase untuk membuat seluruh 5 tabel dan indeks `idx_attendances_tenant_date`.

### 3. Menjalankan Frontend Client PWA (`client/`)
```bash
cd ../client
npm install
cp .env.example .env
# Konfigurasi client/.env (JANGAN commit .env):
# VITE_API_BASE_URL=http://localhost:5000/api/v1
# VITE_SENTRY_DSN=<Opsional DSN proyek Sentry React Anda>
npm run dev
```
Aplikasi klien akan berjalan di `http://localhost:5173`.

### 4. Pemeriksaan Kualitas, Unit Test & Build Produksi
```bash
cd client
npm run lint     # Oxlint — 0 warnings, 0 errors
npm run build    # Vite production bundle -> client/dist/
npm test         # Vitest — 16 unit test (cabang PR #39 / rilis v1.0.0)
npm audit        # Verifikasi 0 kerentanan Critical/High
```
