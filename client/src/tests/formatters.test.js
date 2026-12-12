import { describe, expect, it } from 'vitest';
import {
  maskNik,
  initials,
  diffMinutes,
  workdaysBetween,
} from '../utils/formatters';

describe('Utilitas Privasi UU PDP & Pemformatan Waktu (utils/formatters.js)', () => {
  it('TC-15 [Positive]: maskNik menyamarkan 8 digit tengah NIK 16 digit dan initials menghasilkan 2 huruf kapital', () => {
    expect(maskNik('3173014505950002')).toBe('3173••••••••0002');
    expect(initials('Adam Rizky Febrian')).toBe('AR');
    expect(initials('Dewi Lestari')).toBe('DL');
  });

  it('TC-16 [Boundary]: diffMinutes mengembalikan 0 bila waktu akhir lebih awal dan workdaysBetween melewati akhir pekan', () => {
    const earlier = new Date('2026-12-10T08:00:00Z');
    const later = new Date('2026-12-10T17:30:00Z');
    expect(diffMinutes(later, earlier)).toBe(570);
    expect(diffMinutes(earlier, later)).toBe(0);
    // 2026-12-07 (Senin) s.d. 2026-12-13 (Minggu) = 5 hari kerja (Sabtu & Minggu dilewati)
    expect(workdaysBetween('2026-12-07', '2026-12-13')).toBe(5);
    expect(workdaysBetween('2026-12-13', '2026-12-07')).toBe(0);
  });
});
