-- Phase 2 RLS hardening: enable Row Level Security on mobile read-only reference tables,
-- personal announcement read statuses, and published employee payslips.
-- Purely additive and idempotent (no DROP/TRUNCATE/DELETE).

-- 1. system_settings (readable before login for app branding & version check)
ALTER TABLE public."system_settings" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'system_settings'
      AND policyname = 'system_settings_select_public'
  ) THEN
    CREATE POLICY "system_settings_select_public"
      ON public."system_settings"
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;
END $$;

-- 2. Reference tables (authenticated read-only)
ALTER TABLE public."sites" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'sites'
      AND policyname = 'sites_select_authenticated'
  ) THEN
    CREATE POLICY "sites_select_authenticated"
      ON public."sites"
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

ALTER TABLE public."companies" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'companies'
      AND policyname = 'companies_select_authenticated'
  ) THEN
    CREATE POLICY "companies_select_authenticated"
      ON public."companies"
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

ALTER TABLE public."shifts" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'shifts'
      AND policyname = 'shifts_select_authenticated'
  ) THEN
    CREATE POLICY "shifts_select_authenticated"
      ON public."shifts"
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

ALTER TABLE public."attendance_locations" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'attendance_locations'
      AND policyname = 'attendance_locations_select_authenticated'
  ) THEN
    CREATE POLICY "attendance_locations_select_authenticated"
      ON public."attendance_locations"
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

ALTER TABLE public."patrol_locations" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'patrol_locations'
      AND policyname = 'patrol_locations_select_authenticated'
  ) THEN
    CREATE POLICY "patrol_locations_select_authenticated"
      ON public."patrol_locations"
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

ALTER TABLE public."announcements" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'announcements'
      AND policyname = 'announcements_select_authenticated'
  ) THEN
    CREATE POLICY "announcements_select_authenticated"
      ON public."announcements"
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

-- 3. announcement_read_statuses (authenticated user reads & inserts own rows only)
ALTER TABLE public."announcement_read_statuses" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'announcement_read_statuses'
      AND policyname = 'announcement_read_statuses_select_own'
  ) THEN
    CREATE POLICY "announcement_read_statuses_select_own"
      ON public."announcement_read_statuses"
      FOR SELECT
      TO authenticated
      USING ("userId" = (SELECT auth.uid()::text));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'announcement_read_statuses'
      AND policyname = 'announcement_read_statuses_insert_own'
  ) THEN
    CREATE POLICY "announcement_read_statuses_insert_own"
      ON public."announcement_read_statuses"
      FOR INSERT
      TO authenticated
      WITH CHECK ("userId" = (SELECT auth.uid()::text));
  END IF;
END $$;

-- 4. payroll_payslips (authenticated user reads own published payslips only)
ALTER TABLE public."payroll_payslips" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'payroll_payslips'
      AND policyname = 'payroll_payslips_select_own_published'
  ) THEN
    CREATE POLICY "payroll_payslips_select_own_published"
      ON public."payroll_payslips"
      FOR SELECT
      TO authenticated
      USING (
        "userId" = (SELECT auth.uid()::text)
        AND lower("status") = 'published'
      );
  END IF;
END $$;
