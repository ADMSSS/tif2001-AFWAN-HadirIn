-- ============================================================================
-- HADIRIN DATABASE SCHEMA BASELINE (POSTGRESQL / SUPABASE)
-- Peran: Backend & Database Engineer
-- Catatan: Skrip DDL awal untuk tipe enum, tabel utama, indeks, dan bucket
--          penyimpanan foto presensi (attendance-photos).
-- ============================================================================

-- 1. Tipe Enum Skema Public
DO $$ BEGIN
    CREATE TYPE public.attendance_status AS ENUM (
        'hadir',
        'terlambat',
        'alfa'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE public.user_role AS ENUM (
        'hrd',
        'karyawan'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Tabel Relasional Utama (Multi-Tenant, Pengguna, Presensi, Jurnal, Audit, Consent)
CREATE TABLE IF NOT EXISTS public.tenants (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    company_name character varying(255) NOT NULL,
    license_key character varying(100) NOT NULL UNIQUE,
    max_users integer DEFAULT 50,
    active_until timestamp with time zone NOT NULL,
    office_lat numeric(10,8) NOT NULL,
    office_long numeric(11,8) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    code character varying(10) UNIQUE,
    address text DEFAULT ''::text,
    geofence_radius integer DEFAULT 50 NOT NULL,
    work_start time without time zone DEFAULT '08:00:00'::time without time zone NOT NULL,
    work_end time without time zone DEFAULT '17:00:00'::time without time zone NOT NULL,
    grace_min integer DEFAULT 10 NOT NULL,
    suspended boolean DEFAULT false NOT NULL,
    company_code character varying(20) UNIQUE
);

CREATE TABLE IF NOT EXISTS public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    nik character varying(50) NOT NULL,
    password_hash character varying(255) NOT NULL,
    role character varying(50) NOT NULL,
    full_name character varying(150) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "position" character varying(120) DEFAULT 'Staf'::character varying NOT NULL,
    active boolean DEFAULT true NOT NULL,
    joined_at date DEFAULT CURRENT_DATE NOT NULL,
    left_at date,
    must_change_password boolean DEFAULT true NOT NULL,
    email character varying(255),
    phone character varying(30),
    department character varying(100),
    is_active boolean DEFAULT true,
    CONSTRAINT unique_tenant_nik UNIQUE (tenant_id, nik),
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['SUPER_ADMIN'::character varying, 'COMPANY_ADMIN'::character varying, 'EMPLOYEE'::character varying])::text[])))
);

CREATE TABLE IF NOT EXISTS public.attendances (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
    check_in_time timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    check_out_time timestamp with time zone,
    lat numeric(10,8),
    long numeric(11,8),
    photo_url text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    distance_m integer DEFAULT 0,
    accuracy_m integer DEFAULT 15,
    status character varying(20) DEFAULT 'tepat'::character varying,
    checkout_lat numeric(10,8),
    checkout_long numeric(11,8),
    checkout_photo_url text,
    distance_meters integer,
    CONSTRAINT attendances_status_check CHECK (((status)::text = ANY ((ARRAY['tepat'::character varying, 'terlambat'::character varying])::text[])))
);

CREATE TABLE IF NOT EXISTS public.work_journals (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    attendance_id uuid REFERENCES public.attendances(id) ON DELETE CASCADE,
    task_title character varying(255) NOT NULL,
    description text,
    status character varying(50) DEFAULT 'PENDING'::character varying,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    duration_minutes integer DEFAULT 60 NOT NULL,
    task_status character varying(20) DEFAULT 'selesai'::character varying,
    admin_note text,
    reviewed_at timestamp with time zone,
    reviewer_note text,
    reviewed_by uuid REFERENCES public.users(id),
    CONSTRAINT work_journals_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT work_journals_task_status_check CHECK (((task_status)::text = ANY ((ARRAY['selesai'::character varying, 'berjalan'::character varying, 'tertunda'::character varying])::text[])))
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    actor_name character varying(150) NOT NULL,
    action character varying(64) NOT NULL,
    detail text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.talent_consents (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
    requester_tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
    status character varying(50) DEFAULT 'PENDING'::character varying,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT talent_consents_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying])::text[])))
);

-- 3. Indeks Performa Kueri
CREATE INDEX IF NOT EXISTS idx_attendances_tenant_date ON public.attendances USING btree (tenant_id, check_in_time);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant ON public.audit_logs USING btree (tenant_id, created_at DESC);

-- 4. Bucket Storage & Kebijakan Akses Media Presensi
INSERT INTO storage.buckets (id, name, public, avif_autodetection, file_size_limit, allowed_mime_types, type, versioning_status)
VALUES (
    'attendance-photos',
    'attendance-photos',
    true,
    false,
    2097152,
    NULL,
    'STANDARD',
    'DISABLED'
)
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
    CREATE POLICY "Izinkan Upload dan Baca Foto"
        ON storage.objects
        FOR ALL
        USING (bucket_id = 'attendance-photos')
        WITH CHECK (bucket_id = 'attendance-photos');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
