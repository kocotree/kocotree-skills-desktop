-- Run on each database using a read-only connection after writes have stopped.
-- No user data, access tokens, filenames or object keys are returned.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

SELECT migration_name, finished_at IS NOT NULL AS completed,
       rolled_back_at IS NOT NULL AS rolled_back
FROM _prisma_migrations ORDER BY migration_name;

SELECT 'users' AS relation, count(*) AS rows FROM users
UNION ALL SELECT 'skills', count(*) FROM skills
UNION ALL SELECT 'skill_versions', count(*) FROM skill_versions
UNION ALL SELECT 'skill_files', count(*) FROM skill_files
UNION ALL SELECT 'install_sessions', count(*) FROM install_sessions
UNION ALL SELECT 'tags', count(*) FROM tags
UNION ALL SELECT 'skill_tags', count(*) FROM skill_tags
UNION ALL SELECT 'business_scenarios', count(*) FROM business_scenarios
UNION ALL SELECT 'skill_business_scenarios', count(*) FROM skill_business_scenarios
UNION ALL SELECT 'user_tokens', count(*) FROM user_tokens
UNION ALL SELECT 'department_packs', count(*) FROM department_packs
UNION ALL SELECT 'department_pack_items', count(*) FROM department_pack_items
ORDER BY relation;

-- Compare metadata without accessing the bucket.
SELECT count(*) AS versions, sum(package_size) AS bytes,
       md5(string_agg(md5(jsonb_build_array(id, oss_bucket, oss_object_key,
         checksum_sha256, package_size)::text), '' ORDER BY id)) AS object_refs
FROM skill_versions;
COMMIT;
