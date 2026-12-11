import { z } from 'zod';

/**
 * Skema validasi login multi-tenant (Perusahaan: Kode Perusahaan + NIK 16 digit + Sandi).
 */
export const tenantLoginSchema = z.object({
  companyCode: z.string().min(1, 'Kode perusahaan wajib diisi.'),
  nik: z
    .string()
    .min(1, 'NIK wajib diisi.')
    .regex(/^\d{16}$/, 'NIK harus terdiri dari 16 digit angka.'),
  password: z.string().min(1, 'Kata sandi wajib diisi.'),
});

/**
 * Skema validasi login konsol Super Admin platform.
 */
export const superAdminLoginSchema = z.object({
  username: z.string().min(1, 'Username wajib diisi.'),
  password: z.string().min(1, 'Kata sandi wajib diisi.'),
});

/**
 * Validasi aturan kata sandi kuat pada modal ForcePassword dan profil pengguna.
 * Mengembalikan string pesan galat jika tidak valid, atau '' jika valid.
 */
export function validatePasswordChange(newPassword, confirmPassword, initialPassword = '') {
  if (!newPassword || newPassword.length < 8) {
    return 'Sandi baru minimal 8 karakter.';
  }
  if (!/\d/.test(newPassword) || !/[A-Za-z]/.test(newPassword)) {
    return 'Gunakan kombinasi huruf dan angka.';
  }
  if (initialPassword && newPassword === initialPassword) {
    return 'Sandi baru tidak boleh sama dengan sandi awal.';
  }
  if (newPassword !== confirmPassword) {
    return 'Konfirmasi sandi tidak cocok.';
  }
  return '';
}
