// Only used by the kocotree-01 Compose services. Never print URLs or credentials.
import { PrismaClient } from "@prisma/client";

const mode = process.argv[2];
const migrate = mode === "migrate";

function validate() {
  if (!migrate && mode !== "runtime") throw new Error("Invalid mode");
  const url = new URL(process.env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      url.pathname !== "/skill_platform" ||
      url.port !== (migrate ? "5432" : "6432") ||
      url.username !== (migrate ? "skill_platform_migrator" : "skill_platform_app")) {
    throw new Error("Invalid platform database");
  }
  if (migrate) return;
  for (const name of ["FEISHU_APP_ID", "FEISHU_APP_SECRET", "TOKEN_SECRET",
    "OSS_REGION", "OSS_BUCKET", "OSS_ENDPOINT", "OSS_ACCESS_KEY_ID", "OSS_ACCESS_KEY_SECRET"]) {
    const value = process.env[name]?.trim();
    if (!value || /^(cli_xxx|local-dev-token-secret|replace[-_].*)$/i.test(value)) {
      console.error("Missing or placeholder configuration:", name);
      throw new Error("Invalid configuration");
    }
  }
  if (process.env.STORAGE_DRIVER === "tos") {
    const { S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
    if (S3_REGION !== "cn-shanghai" || S3_ENDPOINT !== "https://tos-s3-cn-shanghai.ivolces.com" ||
        S3_BUCKET !== "kocotree-app-skills-api" || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
      throw new Error("Invalid TOS configuration");
    }
  }
  if (!["aliyun-oss", "tos"].includes(process.env.STORAGE_DRIVER) ||
      process.env.OSS_ENDPOINT.includes("-internal") ||
      process.env.FEISHU_REDIRECT_URI !== "https://skills-api.kktree.cn/api/auth/feishu/callback") {
    throw new Error("Invalid OSS or Feishu configuration");
  }
}

async function checkDatabase() {
  const db = new PrismaClient();
  try {
    if (migrate) {
      // The first migration is an empty baseline. Never apply it to an empty DB.
      const [state] = await db.$queryRaw`
        SELECT EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_trgm') AS extension_ok,
          EXISTS (SELECT FROM public._prisma_migrations
            WHERE migration_name = '20260727000000_add_installation_events'
              AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS baseline_ok,
          NOT EXISTS (SELECT FROM unnest(ARRAY['users','skills','skill_versions',
            'skill_files','install_sessions','tags','skill_tags','user_tokens']) AS t(name)
            WHERE to_regclass('public.' || name) IS NULL) AS tables_ok
      `;
      if (!state.extension_ok || !state.baseline_ok || !state.tables_ok) {
        throw new Error("Incomplete restore");
      }
    } else {
      await db.$queryRaw`SELECT s.id, p.revision, p.department_path, u.department_path,
        v.oss_object_key FROM public.skills s, public.department_packs p,
        public.users u, public.skill_versions v LIMIT 0`;
    }
  } finally {
    await db.$disconnect();
  }
}

try {
  validate();
  await checkDatabase();
} catch {
  console.error(migrate
    ? "Migration blocked. Check migrator URL, pg_trgm, restored tables and Prisma history."
    : "Startup blocked. Check runtime URL, database grants, schema, Feishu and OSS configuration.");
  process.exitCode = 1;
}
