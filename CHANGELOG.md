# Changelog

Seluruh perubahan penting pada proyek **HadirIn — Sistem Presensi Digital Berbasis Geofencing Multi-Tenant** didokumentasikan pada berkas ini.

Format berkas mengikuti standar [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) dan penomoran versi mengacu pada [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2026-12-12

Rilis perdana **HadirIn v1.0.0** mencakup arsitektur lengkap *Zero-Cost Cloud Multi-Tenant B2B Attendance PWA* hasil pengembangan Sprint 1 dan Sprint 2 oleh Kelompok 02 (AFWAN).

### Added
- **Arsitektur Client PWA Modular (`client/`):** Halaman autentikasi multi-role (`AuthPage`), modal wajib ganti sandi (`ForcePassword`), modul karyawan (`EmployeeDashboard`, `EmployeePresensi`, `PresensiFlow`, `EmployeeJurnal`, `EmployeeProfil`), modul Admin Perusahaan (`AdminDashboard`, `AdminKaryawan`, `AdminRekap`, `AdminJurnal`, `AdminTalenta`, `AdminPengaturan`), dan konsol Super Admin (`SuperDashboard`, `SuperTenant`) (PR `#23`, `#29`, `#34`, `#40`).
- **Backend RESTful API & Skema PostgreSQL Multi-Tenant (`server/`, `docs/database_schema.sql`):** 5 tabel relasional terisolasi `tenant_id` (`tenants`, `users`, `attendances`, `work_journals`, `talent_consents`), indeks `idx_attendances_tenant_date`, autentikasi JWT HS256 + `bcrypt`, serta validasi geofencing Haversine 50 meter (PR `#33`).
- **Integrasi End-to-End Tanpa Mock Data:** Penghapusan 100% *seed/mock data* di klien, integrasi REST API langsung dengan interceptor `HTTP 401`, CRUD karyawan dengan *debounced search*, filter status, paginasi *server-side*, *bulk approve* jurnal, unggah foto presensi (`<= 2 MB`, MIME check), dan resolusi *merge conflict* pada `client/src/App.jsx` (PR `#40`).
- **Otomasi Unit Testing & Continuous Integration (CI):** 16 skenario *unit test* Vitest (`positive`, `negative`, & *boundary cases*) pada `client/src/utils/*.test.js` dan workflow `.github/workflows/ci.yml` sebagai *mandatory status check* cabang `main` (PR `#39`).
- **Continuous Deployment (CD) ke Zero-Cost Cloud Hosting:** Pipeline `.github/workflows/cd.yml` dengan unggahan artifact build produksi PWA dan *deploy hook*, konfigurasi `client/vercel.json`, serta publikasi produksi aktif pada `https://tif2001-afwan-hadir-in.vercel.app/` (PR `#41`).
- **Pelacakan Galat Real-Time (`@sentry/react`):** Pemasangan SDK resmi `@sentry/react` pada `client/src/utils/sentry.js` dan `SentryErrorBoundary` pada `client/src/components/ErrorBoundary.jsx` dengan `sendDefaultPii: false` dan pembacaan `VITE_SENTRY_DSN` terenkripsi (PR `#42`).
- **Dokumentasi Teknis Final:** Pembaruan `README.md` (dilengkapi lencana CI/CD & panduan instalasi lokal), penyusunan `docs/user_guide.md` untuk 3 peran RBAC, penyelarasan contoh JSON `docs/api_specifications.md`, dan pembaruan diagram ERD 5 tabel `docs/database_schema.png` + diagram arsitektur `docs/system_architecture.png` (PR `#43`).

### Security
- Penyimpanan 6 rahasia proyek terenkripsi pada **GitHub Actions Secrets** (`DATABASE_URL`, `JWT_SECRET`, `RENDER_DEPLOY_HOOK`, `SENTRY_DSN`, `SUPABASE_STORAGE_KEY`, `VITE_SENTRY_DSN`) tanpa *hardcoded secret* di kode sumber.
- Aktivasi permanen **GitHub Secret Protection (Secret Scanning)**, **Push Protection**, **Dependency Graph**, **Dependabot Alerts**, dan **Dependabot Security Updates**.
- Penambalan kerentanan tingkat **High** pada pustaka transitif `follow-redirects` (`GHSA-mrwp-f3q8-3g9p`) via `npm audit fix` hingga `found 0 vulnerabilities` serta penambahan jadwal pemindaian mingguan `.github/dependabot.yml` (PR `#42`).

### Infrastructure
- Pemberlakuan **Branch Protection Rules** pada cabang `main` (wajib Pull Request, minimal 1 *approval*, *dismiss stale reviews*, dan status check `Client (lint, test & build)` wajib hijau).
- Penambahan templat kolaborasi `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, dan `.github/ISSUE_TEMPLATE/feature_request.md` (PR `#35`).
