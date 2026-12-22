-- Phase 1 RLS hardening: enable Row Level Security (deny-by-default for PostgREST anon/authenticated)
-- on internal and web-only tables not directly accessed by the mobile app.
-- Server-side Prisma connects as a role with BYPASSRLS, so web API routes continue working unchanged.

ALTER TABLE public."payroll_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_bonuses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_calculations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_deduction_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_deduction_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_deductions_applied" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_earning_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_earnings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_national_holidays" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_overtime_hours" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_overtime_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_periods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."payroll_salary_rules" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."_prisma_migrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."auth_activity_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."bulk_import_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."bulk_import_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."cron_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."master_data" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."schedules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."shift_swaps" ENABLE ROW LEVEL SECURITY;
