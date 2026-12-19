import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

// Set dummy environment variables before importing modules that read them at load time
process.env.SUPABASE_URL = 'https://dummy.supabase.co';
process.env.SUPABASE_ANON_KEY = 'dummy-anon-key';
process.env.JWT_SECRET = 'test-jwt-secret-key';

const { default: supabase } = await import('../config/supabase.js');
const { default: authRoutes } = await import('../routes/authRoutes.js');
const { authenticateToken, requireRole } = await import('../middlewares/authMiddleware.js');

let server;
let baseUrl;
let passwordHash;

const mockTenant = {
  id: 'tenant-1',
  company_name: 'PT Demo HadirIn',
  company_code: 'PTDEMO',
  suspended: false,
  active_until: '2099-12-31T23:59:59.000Z'
};

const createSupabaseMock = (overrides = {}) => {
  return (table) => {
    if (table === 'tenants') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => overrides.tenantResult ?? { data: mockTenant, error: null }
          })
        })
      };
    }

    if (table === 'users') {
      const mockUser = {
        id: 'user-1',
        tenant_id: 'tenant-1',
        nik: 'EMP001',
        full_name: 'Budi Santoso',
        role: 'EMPLOYEE',
        email: 'budi@ptdemo.com',
        is_active: true,
        must_change_password: false,
        password_hash: passwordHash,
        tenants: mockTenant
      };

      const chain = {
        eq: () => chain,
        then: (resolve) => resolve(overrides.usersResult ?? { data: [mockUser], error: null })
      };

      return {
        select: () => chain
      };
    }

    if (table === 'audit_logs') {
      return {
        insert: async () => overrides.auditResult ?? { error: null }
      };
    }

    throw new Error(`Unexpected table mock: ${table}`);
  };
};

describe('Auth & RBAC Unit/Integration Tests (Sprint 1)', () => {
  before(async () => {
    passwordHash = await bcrypt.hash('password123', 10);

    const app = express();
    app.use(express.json());
    app.use('/api/v1/auth', authRoutes);
    app.get('/api/v1/audit-logs', authenticateToken, (req, res) => {
      if (!requireRole(req, res, ['COMPANY_ADMIN', 'SUPER_ADMIN'])) return;
      res.status(200).json({ success: true, data: [] });
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}/api/v1`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  beforeEach(() => {
    supabase.from = createSupabaseMock();
  });

  it('TC-01 (Positive): POST /api/v1/auth/login dengan kredensial valid mengembalikan 200 OK, token JWT, dan user tanpa password_hash', async () => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nik: 'EMP001',
        password: 'password123',
        company_code: 'PTDEMO'
      })
    });

    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.ok(body.token, 'Token JWT harus ada');

    const decoded = jwt.verify(body.token, process.env.JWT_SECRET);
    assert.equal(decoded.nik, 'EMP001');
    assert.equal(decoded.role, 'EMPLOYEE');
    assert.equal(body.user.password_hash, undefined);
  });

  it('TC-02 (Negative): POST /api/v1/auth/login dengan password salah mengembalikan 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nik: 'EMP001',
        password: 'password_salah',
        company_code: 'PTDEMO'
      })
    });

    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.success, false);
  });

  it('TC-03 (Boundary/Negative): POST /api/v1/auth/login dengan input wajib kosong mengembalikan 400 Bad Request', async () => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nik: ''
      })
    });

    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.success, false);
  });

  it('TC-04 (Negative): Akses endpoint terproteksi tanpa header Authorization mengembalikan 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        old_password: 'password123',
        new_password: 'newpassword123'
      })
    });

    const body = await res.json();
    assert.equal(res.status, 401);
    assert.equal(body.success, false);
  });

  it('TC-05 (Negative): Akses endpoint terproteksi dengan token JWT tidak valid mengembalikan 403 Forbidden', async () => {
    const res = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token_palsu_tidak_valid'
      },
      body: JSON.stringify({
        old_password: 'password123',
        new_password: 'newpassword123'
      })
    });

    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.success, false);
  });

  it('TC-06 (RBAC/Negative): Akses endpoint khusus admin dengan token valid ber-role EMPLOYEE mengembalikan 403 Forbidden', async () => {
    const employeeToken = jwt.sign(
      { id: 'user-1', tenant_id: 'tenant-1', nik: 'EMP001', role: 'EMPLOYEE' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const res = await fetch(`${baseUrl}/audit-logs`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${employeeToken}`
      }
    });

    const body = await res.json();
    assert.equal(res.status, 403);
    assert.equal(body.success, false);
  });
});
