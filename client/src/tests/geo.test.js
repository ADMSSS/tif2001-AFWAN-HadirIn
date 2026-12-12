import { describe, expect, it } from 'vitest';
import {
  MAX_ACCURACY_M,
  haversine,
  offsetMeters,
  validateLocation,
} from '../utils/geo';

const OFFICE = {
  lat: -6.229728,
  lng: 106.8295,
  radius: 50,
};

describe('Geofencing GPS Haversine & Deteksi Anti-Fake-GPS (geo.js)', () => {
  it('TC-07 [Positive]: validateLocation meluluskan presensi asli di dalam radius dan akurasi aman', () => {
    const insidePoint = offsetMeters(OFFICE.lat, OFFICE.lng, 20, 10);
    const result = validateLocation(OFFICE, {
      lat: insidePoint.lat,
      lng: insidePoint.lng,
      accuracy: 15,
      mocked: false,
    });
    expect(result.ok).toBe(true);
    expect(result.distance).toBeLessThan(OFFICE.radius);
    expect(result.checks.every((c) => c.ok)).toBe(true);
  });

  it('TC-08 [Boundary]: validateLocation meluluskan akurasi tepat 100 m dan menolak akurasi 0 m serta 100.1 m', () => {
    const atLimit = validateLocation(OFFICE, {
      lat: OFFICE.lat,
      lng: OFFICE.lng,
      accuracy: MAX_ACCURACY_M,
      mocked: false,
    });
    const aboveLimit = validateLocation(OFFICE, {
      lat: OFFICE.lat,
      lng: OFFICE.lng,
      accuracy: MAX_ACCURACY_M + 0.1,
      mocked: false,
    });
    const zeroAccuracy = validateLocation(OFFICE, {
      lat: OFFICE.lat,
      lng: OFFICE.lng,
      accuracy: 0,
      mocked: false,
    });

    expect(atLimit.ok).toBe(true);
    expect(aboveLimit.ok).toBe(false);
    expect(zeroAccuracy.ok).toBe(false);
    expect(aboveLimit.checks.find((c) => c.id === 'akurasi')?.ok).toBe(false);
  });

  it('TC-09 [Boundary]: validateLocation meluluskan titik pada batas radius dan menolak titik di luar radius kantor', () => {
    const onEdge = offsetMeters(OFFICE.lat, OFFICE.lng, 49.5, 0);
    const outside = offsetMeters(OFFICE.lat, OFFICE.lng, 65, 0);

    const edgeRes = validateLocation(OFFICE, {
      ...onEdge,
      accuracy: 12,
      mocked: false,
    });
    const outRes = validateLocation(OFFICE, {
      ...outside,
      accuracy: 12,
      mocked: false,
    });

    expect(edgeRes.ok).toBe(true);
    expect(outRes.ok).toBe(false);
    expect(outRes.distance).toBeGreaterThan(OFFICE.radius);
    expect(outRes.checks.find((c) => c.id === 'radius')?.ok).toBe(false);
  });

  it('TC-10 [Negative]: validateLocation menolak sinyal fake GPS (mocked: true) meski jarak 0 meter', () => {
    const res = validateLocation(OFFICE, {
      lat: OFFICE.lat,
      lng: OFFICE.lng,
      accuracy: 5,
      mocked: true,
    });
    expect(res.ok).toBe(false);
    expect(res.distance).toBe(0);
    expect(res.checks.find((c) => c.id === 'mock')?.ok).toBe(false);
  });

  it('TC-11 [Positive]: haversine menghitung 0 meter untuk titik identik dan ~50 meter untuk pergeseran 50 m', () => {
    expect(haversine(OFFICE.lat, OFFICE.lng, OFFICE.lat, OFFICE.lng)).toBe(0);
    const shifted = offsetMeters(OFFICE.lat, OFFICE.lng, 50, 0);
    const dist = haversine(OFFICE.lat, OFFICE.lng, shifted.lat, shifted.lng);
    expect(dist).toBeGreaterThan(49);
    expect(dist).toBeLessThan(51);
  });
});
