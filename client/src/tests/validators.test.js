import { describe, expect, it } from 'vitest';
import {
  tenantLoginSchema,
  superAdminLoginSchema,
  validatePasswordChange,
} from '../utils/validators';

describe('Validasi Form Autentikasi (Zod v4) & ForcePassword', () => {
  it('TC-01 [Positive]: tenantLoginSchema menerima kode perusahaan, NIK 16 digit, dan kata sandi valid', () => {
    const result = tenantLoginSchema.safeParse({
      companyCode: 'NLG',
      nik: '3173014505950002',
      password: 'Karyawan1',
    });
    expect(result.success).toBe(true);
    expect(result.data.companyCode).toBe('NLG');
    expect(result.data.nik).toBe('3173014505950002');
  });

  it('TC-02 [Negative]: tenantLoginSchema menolak companyCode kosong dan kata sandi kosong', () => {
    const result = tenantLoginSchema.safeParse({
      companyCode: '',
      nik: '3173014505950002',
      password: '',
    });
    expect(result.success).toBe(false);
    const messages = result.error.issues.map((i) => i.message);
    expect(messages).toContain('Kode perusahaan wajib diisi.');
    expect(messages).toContain('Kata sandi wajib diisi.');
  });

  it('TC-03 [Boundary]: tenantLoginSchema menolak NIK 15 digit, 17 digit, dan non-numerik', () => {
    const nik15 = tenantLoginSchema.safeParse({
      companyCode: 'NLG',
      nik: '317301450595000',
      password: 'Karyawan1',
    });
    const nik17 = tenantLoginSchema.safeParse({
      companyCode: 'NLG',
      nik: '31730145059500021',
      password: 'Karyawan1',
    });
    const nikAlpha = tenantLoginSchema.safeParse({
      companyCode: 'NLG',
      nik: '317301450595000A',
      password: 'Karyawan1',
    });

    expect(nik15.success).toBe(false);
    expect(nik17.success).toBe(false);
    expect(nikAlpha.success).toBe(false);
    expect(nik15.error.issues[0].message).toBe(
      'NIK harus terdiri dari 16 digit angka.'
    );
  });

  it('TC-04 [Positive]: superAdminLoginSchema menerima username dan kata sandi valid', () => {
    const valid = superAdminLoginSchema.safeParse({
      username: 'superadmin',
      password: 'Admin123',
    });
    const invalid = superAdminLoginSchema.safeParse({
      username: '',
      password: '',
    });
    expect(valid.success).toBe(true);
    expect(invalid.success).toBe(false);
  });

  it('TC-05 [Boundary]: validatePasswordChange menolak 7 karakter dan meluluskan tepat 8 karakter huruf+angka', () => {
    expect(validatePasswordChange('Abc1234', 'Abc1234', 'Init1234')).toBe(
      'Sandi baru minimal 8 karakter.'
    );
    expect(validatePasswordChange('Abc12345', 'Abc12345', 'Init1234')).toBe('');
  });

  it('TC-06 [Negative]: validatePasswordChange menolak tanpa huruf/angka, sama dengan sandi awal, dan konfirmasi beda', () => {
    expect(validatePasswordChange('12345678', '12345678', 'Init1234')).toBe(
      'Gunakan kombinasi huruf dan angka.'
    );
    expect(validatePasswordChange('abcdefgh', 'abcdefgh', 'Init1234')).toBe(
      'Gunakan kombinasi huruf dan angka.'
    );
    expect(validatePasswordChange('Init1234', 'Init1234', 'Init1234')).toBe(
      'Sandi baru tidak boleh sama dengan sandi awal.'
    );
    expect(validatePasswordChange('Baru1234', 'Beda1234', 'Init1234')).toBe(
      'Konfirmasi sandi tidak cocok.'
    );
  });
});
