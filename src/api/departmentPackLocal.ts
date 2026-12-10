import { localSkillService } from "./index";
import { inspectPreparedLocalSkillPackage } from "./skillPackage";
import type { LocalSkillRecord } from "./contracts";

/** Native scans report the installed metadata hash, not the current file contents. */
export async function scanPackSkillsForRemoval(
  skillIds: string[],
): Promise<LocalSkillRecord[]> {
  const records = await localSkillService.scanSkills();
  const ids = new Set(skillIds);
  const hashes = new Map<string, string>();
  const verified: LocalSkillRecord[] = [];
  for (const record of records) {
    if (!record.skillId || !ids.has(record.skillId)) {
      verified.push(record);
      continue;
    }
    const path = record.resolvedPath || record.installPath;
    let hash = hashes.get(path);
    if (!hash) {
      try {
        const file = await localSkillService.packageSkill(
          path,
          record.skillName,
        );
        const prepared = await inspectPreparedLocalSkillPackage(file);
        hash = prepared.inspection.contentHash;
        if (!hash) throw new Error("未取得文件内容哈希");
        hashes.set(path, hash);
      } catch (error) {
        throw new Error(
          `无法验证「${record.displayName}」的本地内容，未执行卸载：${error instanceof Error ? error.message : "读取失败"}`,
        );
      }
    }
    verified.push({
      ...record,
      contentHash: hash,
      status: hash === record.contentHash ? record.status : "PLATFORM_MODIFIED",
    });
  }
  return verified;
}
