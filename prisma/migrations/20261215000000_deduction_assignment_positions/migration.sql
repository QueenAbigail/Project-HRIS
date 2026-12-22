-- Purely additive migration: support optional positionId and multiple positions per site deduction rule
ALTER TABLE "payroll_deduction_assignments"
  ADD COLUMN IF NOT EXISTS "positionId" TEXT;

ALTER TABLE "payroll_deduction_assignments"
  DROP CONSTRAINT IF EXISTS "deduction_rule_site_assignments_deductionRuleId_siteId_key";

DROP INDEX IF EXISTS "deduction_rule_site_assignments_deductionRuleId_siteId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "payroll_deduction_assignments_unique"
  ON "payroll_deduction_assignments" ("deductionRuleId", "siteId", COALESCE("positionId", ''));

CREATE INDEX IF NOT EXISTS "payroll_deduction_assignments_deductionRuleId_idx"
  ON "payroll_deduction_assignments" ("deductionRuleId");

CREATE INDEX IF NOT EXISTS "payroll_deduction_assignments_positionId_idx"
  ON "payroll_deduction_assignments" ("positionId");

DO $$ BEGIN
  ALTER TABLE "payroll_deduction_assignments"
    ADD CONSTRAINT "payroll_deduction_assignments_positionId_fkey"
    FOREIGN KEY ("positionId") REFERENCES "master_data"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
