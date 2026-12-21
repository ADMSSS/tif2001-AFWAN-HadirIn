import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, validatePhotoDataUrl } from '../services/api';

const makeDataUrl = (mime, byteLen) => {
  const base64Len = Math.floor((byteLen * 4) / 3);
  return `data:${mime};base64,${'A'.repeat(base64Len)}`;
};

describe('Validasi Unggah Foto Kamera WebRTC (services/api.js)', () => {
  it('TC-12 [Positive]: validatePhotoDataUrl menerima MIME image/jpeg, image/png, dan image/webp di bawah 2 MB', () => {
    for (const mime of ['image/jpeg', 'image/png', 'image/webp']) {
      const res = validatePhotoDataUrl(makeDataUrl(mime, 1024));
      expect(res.ok).toBe(true);
      expect(res.mime).toBe(mime);
      expect(res.byteSize).toBeLessThanOrEqual(MAX_UPLOAD_BYTES);
    }
  });

  it('TC-13 [Negative]: validatePhotoDataUrl menolak MIME terlarang (gif/pdf), string kosong, dan format bukan Data URL', () => {
    const gifRes = validatePhotoDataUrl(makeDataUrl('image/gif', 512));
    const pdfRes = validatePhotoDataUrl(makeDataUrl('application/pdf', 512));
    const emptyRes = validatePhotoDataUrl('');
    const plainUrlRes = validatePhotoDataUrl('https://evil.example/fake.jpg');

    expect(gifRes.ok).toBe(false);
    expect(gifRes.error).toContain('Tipe berkas ditolak');
    expect(pdfRes.ok).toBe(false);
    expect(emptyRes.ok).toBe(false);
    expect(plainUrlRes.ok).toBe(false);
    expect(plainUrlRes.error).toBe('Format data foto tidak valid.');
  });

  it('TC-14 [Boundary]: validatePhotoDataUrl meluluskan ukuran tepat 2 MB dan menolak ukuran melebihi 2 MB', () => {
    const exactLimitBase64Len = Math.floor((MAX_UPLOAD_BYTES * 4) / 3);
    const exact2Mb = `data:image/jpeg;base64,${'A'.repeat(exactLimitBase64Len)}`;
    const over2Mb = `data:image/jpeg;base64,${'A'.repeat(exactLimitBase64Len + 4)}`;

    const exactRes = validatePhotoDataUrl(exact2Mb);
    const overRes = validatePhotoDataUrl(over2Mb);

    expect(exactRes.ok).toBe(true);
    expect(exactRes.byteSize).toBeLessThanOrEqual(MAX_UPLOAD_BYTES);
    expect(overRes.ok).toBe(false);
    expect(overRes.error).toBe('Ukuran berkas melebihi batas maksimal 2 MB.');
  });
});
