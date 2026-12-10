-- Existing packs lack a trustworthy historical department path.
-- Keep them administrator-only until their department_path is explicitly assigned.
ALTER TABLE "department_packs"
  ADD COLUMN "department_path" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
