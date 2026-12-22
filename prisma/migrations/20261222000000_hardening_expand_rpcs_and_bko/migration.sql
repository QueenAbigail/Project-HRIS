-- Hardening Expand Phase (Zero-Downtime):
-- 1. Add 3 SECURITY DEFINER RPCs for mobile migration before revoking direct legacy access:
--    - public.get_my_profile()
--    - public.get_public_users(p_user_ids text[] DEFAULT NULL)
--    - public.check_device_binding(p_device_id text)
-- 2. Tighten bko_assignments SELECT policy (mobile already filters by siteId).
-- NOTE: Legacy policies/grants on users, notifications, and device_bindings are intentionally
--       kept intact until Expo OTA rollout completes (Contract Phase).

-- 1. get_my_profile(): full own profile for the authenticated user only
CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS TABLE (
  id text,
  "employeeCode" text,
  name text,
  email text,
  "personalEmail" text,
  initials text,
  avatar text,
  department text,
  "position" text,
  "positionId" text,
  role text,
  status text,
  "companyId" text,
  "companyName" text,
  "siteId" text,
  "siteName" text,
  "joinDate" date,
  "birthCity" text,
  "birthDate" date,
  gender text,
  religion text,
  "bloodType" text,
  "maritalStatus" text,
  "employmentStatus" text,
  "phoneNumber" text,
  address text,
  "ktpNumber" text,
  "bpjsNumber" text,
  "npwpNumber" text,
  "ktaNumber" text,
  "ktaExpiry" date,
  "bankName" text,
  "accountHolder" text,
  "accountNumber" text,
  "allowMobileAttendance" boolean,
  "allowWebAppAccess" boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id,
    u."employeeCode",
    u.name,
    u.email,
    u."personalEmail",
    u.initials,
    u.avatar,
    u.department,
    u."position",
    u."positionId",
    u.role::text,
    u.status::text,
    u."companyId",
    c.name AS "companyName",
    u."siteId",
    s.name AS "siteName",
    u."joinDate",
    u."birthCity",
    u."birthDate",
    u.gender,
    u.religion,
    u."bloodType",
    u."maritalStatus",
    u."employmentStatus",
    u."phoneNumber",
    u.address,
    u."ktpNumber",
    u."bpjsNumber",
    u."npwpNumber",
    u."ktaNumber",
    u."ktaExpiry",
    u."bankName",
    u."accountHolder",
    u."accountNumber",
    u."allowMobileAttendance",
    u."allowWebAppAccess"
  FROM public."users" u
  LEFT JOIN public."sites" s ON s.id = u."siteId"
  LEFT JOIN public."companies" c ON c.id = u."companyId"
  WHERE u.id = (SELECT auth.uid()::text)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;

-- 2. get_public_users(p_user_ids): non-sensitive user fields only, scoped like current RLS.
--    phoneNumber is only populated for self, privileged admin/HO viewers, or SOS senders
--    who have sent an SOS notification to the authenticated caller.
--    Never returns ktpNumber, npwpNumber, bpjsNumber, bank fields, address, birth fields,
--    personalEmail, or expoPushToken.
CREATE OR REPLACE FUNCTION public.get_public_users(p_user_ids text[] DEFAULT NULL)
RETURNS TABLE (
  id text,
  name text,
  "employeeCode" text,
  role text,
  "position" text,
  "siteId" text,
  "siteName" text,
  avatar text,
  "phoneNumber" text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id,
    u.name,
    u."employeeCode",
    u.role::text,
    u."position",
    u."siteId",
    s.name AS "siteName",
    u.avatar,
    CASE
      WHEN u.id = (SELECT auth.uid()::text)
        OR (SELECT public.rls_is_privileged_viewer())
        OR EXISTS (
          SELECT 1
          FROM public."notifications" n
          WHERE n."userId" = (SELECT auth.uid()::text)
            AND n.metadata->>'type' = 'sos'
            AND n.metadata->>'senderId' = u.id
        )
      THEN u."phoneNumber"
      ELSE NULL
    END AS "phoneNumber"
  FROM public."users" u
  LEFT JOIN public."sites" s ON s.id = u."siteId"
  WHERE (SELECT auth.uid()::text) IS NOT NULL
    AND (p_user_ids IS NULL OR u.id = ANY(p_user_ids))
    AND (
      u.id = (SELECT auth.uid()::text)
      OR (u."siteId" IS NOT NULL AND u."siteId" = (SELECT public.rls_current_user_site_id()))
      OR (SELECT public.rls_is_privileged_viewer())
      OR u.role::text IN ('SUPER_ADMIN', 'HR_ADMIN')
      OR EXISTS (
        SELECT 1
        FROM public."announcements" a
        WHERE a."createdBy" = u.id
      )
      OR EXISTS (
        SELECT 1
        FROM public."notifications" n
        WHERE n."userId" = (SELECT auth.uid()::text)
          AND n.metadata IS NOT NULL
          AND u.id IN (
            n.metadata->>'senderId',
            n.metadata->>'applicantId',
            n.metadata->>'substituteId',
            n.metadata->>'replacedUserId',
            n.metadata->>'replacementUserId'
          )
      )
    )
  ORDER BY u.name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_public_users(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_users(text[]) TO authenticated;

-- 3. check_device_binding(p_device_id): boolean-only status check without leaking other users' info
CREATE OR REPLACE FUNCTION public.check_device_binding(p_device_id text)
RETURNS TABLE (
  "ownedByMe" boolean,
  "boundToOther" boolean,
  "userBoundToOtherDevice" boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM public."device_bindings" db
      WHERE db."deviceId" = p_device_id
        AND db."userId" = (SELECT auth.uid()::text)
    ) AS "ownedByMe",
    EXISTS (
      SELECT 1
      FROM public."device_bindings" db
      WHERE db."deviceId" = p_device_id
        AND db."userId" <> (SELECT auth.uid()::text)
    ) AS "boundToOther",
    EXISTS (
      SELECT 1
      FROM public."device_bindings" db
      WHERE db."userId" = (SELECT auth.uid()::text)
        AND db."deviceId" <> p_device_id
    ) AS "userBoundToOtherDevice"
  WHERE (SELECT auth.uid()::text) IS NOT NULL
    AND p_device_id IS NOT NULL
    AND btrim(p_device_id) <> '';
$$;

REVOKE ALL ON FUNCTION public.check_device_binding(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_device_binding(text) TO authenticated;

-- 4. Tighten bko_assignments SELECT policy (safe immediately; mobile filters by siteId)
DROP POLICY IF EXISTS "bko_assignments_select_authenticated" ON public."bko_assignments";
DROP POLICY IF EXISTS "bko_assignments_select_scoped" ON public."bko_assignments";
CREATE POLICY "bko_assignments_select_scoped"
  ON public."bko_assignments"
  FOR SELECT
  TO authenticated
  USING (
    "substituteId" = (SELECT auth.uid()::text)
    OR (SELECT public.rls_is_privileged_viewer())
    OR EXISTS (
      SELECT 1
      FROM public."leaves" l
      WHERE l.id = "bko_assignments"."leaveId"
        AND (
          l."userId" = (SELECT auth.uid()::text)
          OR l."replacementUserId" = (SELECT auth.uid()::text)
          OR (
            public.rls_user_site_id(l."userId") IS NOT NULL
            AND public.rls_user_site_id(l."userId") = (SELECT public.rls_current_user_site_id())
          )
        )
    )
  );
