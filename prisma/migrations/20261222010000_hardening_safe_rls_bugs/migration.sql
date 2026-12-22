-- Purely additive / idempotent RLS policy hardening for bugs that do NOT wait on Expo OTA.
-- Zero table drops, zero column drops, zero row deletes.

BEGIN;

-- 1. Privileged viewer helper: require ACTIVE status and explicit management role.
-- Removes the legacy site code/name ('HO' / 'head office') heuristic.
CREATE OR REPLACE FUNCTION public.rls_is_privileged_viewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public."users" u
    WHERE u.id = (SELECT auth.uid()::text)
      AND u.status = 'ACTIVE'
      AND u.role::text IN ('SUPER_ADMIN', 'HR_ADMIN', 'MANAGER')
  );
$function$;

-- 2. Lock leaves INSERT so employees cannot self-approve or forge working-day breakdown.
DROP POLICY IF EXISTS leaves_insert_own ON public."leaves";
CREATE POLICY leaves_insert_own
  ON public."leaves"
  FOR INSERT
  TO authenticated
  WITH CHECK (
    "userId" = (SELECT auth.uid()::text)
    AND status = 'Pending'
    AND "workingDaysCount" = 0
    AND "dayBreakdown" IS NULL
  );

-- 3. Lock BKO self-claim INSERT to active status on an Approved, same-site leave owned by someone else.
DROP POLICY IF EXISTS bko_assignments_insert_self ON public."bko_assignments";
CREATE POLICY bko_assignments_insert_self
  ON public."bko_assignments"
  FOR INSERT
  TO authenticated
  WITH CHECK (
    "substituteId" = (SELECT auth.uid()::text)
    AND status = 'Aktif'
    AND EXISTS (
      SELECT 1
      FROM public."leaves" l
      JOIN public."users" applicant ON applicant.id = l."userId"
      JOIN public."users" sub ON sub.id = (SELECT auth.uid()::text)
      WHERE l.id = "bko_assignments"."leaveId"
        AND l.status = 'Approved'
        AND l."userId" <> (SELECT auth.uid()::text)
        AND applicant."siteId" = sub."siteId"
        AND sub.status = 'ACTIVE'
    )
  );

-- 4. Scope announcements SELECT to privileged viewers or active, non-expired, targeted announcements.
DROP POLICY IF EXISTS announcements_select_authenticated ON public."announcements";
CREATE POLICY announcements_select_authenticated
  ON public."announcements"
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.rls_is_privileged_viewer())
    OR (
      "isActive" = true
      AND ("expiresAt" IS NULL OR "expiresAt" > now())
      AND (
        "recipientType" = 'ALL_EMPLOYEES'
        OR (
          "recipientType" = 'SITE_WIDE'
          AND "recipientSiteId" = (SELECT public.rls_current_user_site_id())
        )
        OR EXISTS (
          SELECT 1
          FROM public."announcement_read_statuses" ars
          WHERE ars."announcementId" = announcements.id
            AND ars."userId" = (SELECT auth.uid()::text)
        )
      )
    )
  );

COMMIT;
