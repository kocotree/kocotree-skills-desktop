-- Department Skill Packs and pack-to-skill ordered memberships.

CREATE TABLE "department_packs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" TEXT NOT NULL,
  "department_name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "created_by" UUID,
  "updated_by" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "department_packs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "department_packs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "department_packs_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "department_packs_department_name_idx" ON "department_packs"("department_name");
CREATE INDEX "department_packs_updated_at_idx" ON "department_packs"("updated_at" DESC);

CREATE TABLE "department_pack_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "pack_id" UUID NOT NULL,
  "skill_id" UUID NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "department_pack_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "department_pack_items_pack_id_fkey" FOREIGN KEY ("pack_id") REFERENCES "department_packs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "department_pack_items_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "department_pack_items_pack_skill_key" ON "department_pack_items"("pack_id", "skill_id");
CREATE INDEX "department_pack_items_skill_id_idx" ON "department_pack_items"("skill_id");
