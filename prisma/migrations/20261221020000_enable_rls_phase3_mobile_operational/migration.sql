-- Phase 3 RLS hardening: enable Row Level Security on the remaining 6 operational tables
-- and replace overly permissive legacy policies on device_bindings and users.
-- Includes SECURITY DEFINER helpers to avoid recursive policy evaluation and
-- column-level UPDATE grants on users and notifications to prevent privilege escalation.

-- 1. SECURITY DEFINER helper functions (non-recursive role/site lookups)
CREATE OR REPLACE FUNCTION public.rls_current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.role::text
  FROM public."users" u
  WHERE u.id = (SELECT auth.uid()::text)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.rls_current_user_site_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u."siteId"
  FROM public."users" u
  WHERE u.id = (SELECT auth.uid()::text)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.rls_user_site_id(target_user_id text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u."siteId"
  FROM public."users" u
  WHERE u.id = target_user_id
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.rls_is_privileged_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public."users" u
    LEFT JOIN public."sites" s ON s.id = u."siteId"
    WHERE u.id = (SELECT auth.uid()::text)
      AND (
        u.role::text IN ('SUPER_ADMIN', 'HR_ADMIN', 'MANAGER')
        OR (s.id IS NOT NULL AND (upper(s.code) = 'HO' OR lower(s.name) LIKE '%head office%'))
      )
  );
$$;

REVOKE ALL ON FUNCTION public.rls_current_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_current_user_site_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_user_site_id(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_is_privileged_viewer() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rls_current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rls_current_user_site_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rls_user_site_id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rls_is_privileged_viewer() TO authenticated;

-- 2. attendances
ALTER TABLE public."attendances" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "attendances_select_scoped" ON public."attendances";
CREATE POLICY "attendances_select_scoped"
  ON public."attendances"
  FOR SELECT
  TO authenticated
  USING (
    "userId" = (SELECT auth.uid()::text)
    OR (
      public.rls_user_site_id("userId") IS NOT NULL
      AND public.rls_user_site_id("userId") = (SELECT public.rls_current_user_site_id())
    )
    OR (SELECT public.rls_is_privileged_viewer())
  );

DROP POLICY IF EXISTS "attendances_insert_own" ON public."attendances";
CREATE POLICY "attendances_insert_own"
  ON public."attendances"
  FOR INSERT
  TO authenticated
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

DROP POLICY IF EXISTS "attendances_update_own" ON public."attendances";
CREATE POLICY "attendances_update_own"
  ON public."attendances"
  FOR UPDATE
  TO authenticated
  USING ("userId" = (SELECT auth.uid()::text))
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

-- 3. leaves
ALTER TABLE public."leaves" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "leaves_select_scoped" ON public."leaves";
CREATE POLICY "leaves_select_scoped"
  ON public."leaves"
  FOR SELECT
  TO authenticated
  USING (
    "userId" = (SELECT auth.uid()::text)
    OR "replacementUserId" = (SELECT auth.uid()::text)
    OR (
      public.rls_user_site_id("userId") IS NOT NULL
      AND public.rls_user_site_id("userId") = (SELECT public.rls_current_user_site_id())
    )
    OR (SELECT public.rls_is_privileged_viewer())
  );

DROP POLICY IF EXISTS "leaves_insert_own" ON public."leaves";
CREATE POLICY "leaves_insert_own"
  ON public."leaves"
  FOR INSERT
  TO authenticated
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

-- 4. patrols
ALTER TABLE public."patrols" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "patrols_select_scoped" ON public."patrols";
CREATE POLICY "patrols_select_scoped"
  ON public."patrols"
  FOR SELECT
  TO authenticated
  USING (
    "userId" = (SELECT auth.uid()::text)
    OR ("siteId" IS NOT NULL AND "siteId" = (SELECT public.rls_current_user_site_id()))
    OR (SELECT public.rls_is_privileged_viewer())
  );

DROP POLICY IF EXISTS "patrols_insert_own" ON public."patrols";
CREATE POLICY "patrols_insert_own"
  ON public."patrols"
  FOR INSERT
  TO authenticated
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

-- 5. patrol_evidence
ALTER TABLE public."patrol_evidence" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "patrol_evidence_select_scoped" ON public."patrol_evidence";
CREATE POLICY "patrol_evidence_select_scoped"
  ON public."patrol_evidence"
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public."patrols" p
      WHERE p.id = "patrol_evidence"."patrolId"
        AND (
          p."userId" = (SELECT auth.uid()::text)
          OR (p."siteId" IS NOT NULL AND p."siteId" = (SELECT public.rls_current_user_site_id()))
          OR (SELECT public.rls_is_privileged_viewer())
        )
    )
  );

DROP POLICY IF EXISTS "patrol_evidence_insert_own" ON public."patrol_evidence";
CREATE POLICY "patrol_evidence_insert_own"
  ON public."patrol_evidence"
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public."patrols" p
      WHERE p.id = "patrol_evidence"."patrolId"
        AND p."userId" = (SELECT auth.uid()::text)
    )
  );

-- 6. bko_assignments
ALTER TABLE public."bko_assignments" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bko_assignments_select_authenticated" ON public."bko_assignments";
CREATE POLICY "bko_assignments_select_authenticated"
  ON public."bko_assignments"
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "bko_assignments_insert_self" ON public."bko_assignments";
CREATE POLICY "bko_assignments_insert_self"
  ON public."bko_assignments"
  FOR INSERT
  TO authenticated
  WITH CHECK ("substituteId" = (SELECT auth.uid()::text));

-- 7. notifications (column-level UPDATE restricted to isRead and updatedAt)
ALTER TABLE public."notifications" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON public."notifications";
CREATE POLICY "notifications_select_own"
  ON public."notifications"
  FOR SELECT
  TO authenticated
  USING ("userId" = (SELECT auth.uid()::text));

DROP POLICY IF EXISTS "notifications_insert_authenticated" ON public."notifications";
CREATE POLICY "notifications_insert_authenticated"
  ON public."notifications"
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "notifications_update_own" ON public."notifications";
CREATE POLICY "notifications_update_own"
  ON public."notifications"
  FOR UPDATE
  TO authenticated
  USING ("userId" = (SELECT auth.uid()::text))
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

REVOKE UPDATE ON public."notifications" FROM authenticated;
GRANT UPDATE ("isRead", "updatedAt") ON public."notifications" TO authenticated;

-- 8. device_bindings (replace legacy public ALL policy "Access")
ALTER TABLE public."device_bindings" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Access" ON public."device_bindings";
DROP POLICY IF EXISTS "device_bindings_select_authenticated" ON public."device_bindings";
CREATE POLICY "device_bindings_select_authenticated"
  ON public."device_bindings"
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "device_bindings_insert_own" ON public."device_bindings";
CREATE POLICY "device_bindings_insert_own"
  ON public."device_bindings"
  FOR INSERT
  TO authenticated
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

DROP POLICY IF EXISTS "device_bindings_update_own" ON public."device_bindings";
CREATE POLICY "device_bindings_update_own"
  ON public."device_bindings"
  FOR UPDATE
  TO authenticated
  USING ("userId" = (SELECT auth.uid()::text))
  WITH CHECK ("userId" = (SELECT auth.uid()::text));

-- 9. users (replace legacy ALL policy "Acess", restrict UPDATE to expoPushToken & updatedAt)
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acess" ON public."users";
DROP POLICY IF EXISTS "users_select_scoped" ON public."users";
CREATE POLICY "users_select_scoped"
  ON public."users"
  FOR SELECT
  TO authenticated
  USING (
    id = (SELECT auth.uid()::text)
    OR ("siteId" IS NOT NULL AND "siteId" = (SELECT public.rls_current_user_site_id()))
    OR (SELECT public.rls_is_privileged_viewer())
    OR role::text IN ('SUPER_ADMIN', 'HR_ADMIN')
    OR EXISTS (
      SELECT 1
      FROM public."announcements" a
      WHERE a."createdBy" = "users".id
    )
    OR EXISTS (
      SELECT 1
      FROM public."notifications" n
      WHERE n."userId" = (SELECT auth.uid()::text)
        AND n.metadata IS NOT NULL
        AND "users".id IN (
          n.metadata->>'senderId',
          n.metadata->>'applicantId',
          n.metadata->>'substituteId',
          n.metadata->>'replacedUserId',
          n.metadata->>'replacementUserId'
        )
    )
  );

DROP POLICY IF EXISTS "users_update_own_push_token" ON public."users";
CREATE POLICY "users_update_own_push_token"
  ON public."users"
  FOR UPDATE
  TO authenticated
  USING (id = (SELECT auth.uid()::text))
  WITH CHECK (id = (SELECT auth.uid()::text));

REVOKE UPDATE ON public."users" FROM authenticated;
GRANT UPDATE ("expoPushToken", "updatedAt") ON public."users" TO authenticated;
