import type { LocalSkillRecord } from "./contracts";
const KEY = "kocotree.department-pack-ownership.v1";
interface Ownership {
  manual: boolean;
  packs: string[];
  installedAt: string | null;
  contentHash: string;
}
type Ledger = Record<string, Ownership>;
function read(): Ledger {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([, value]) =>
          value &&
          typeof value.manual === "boolean" &&
          Array.isArray(value.packs) &&
          value.packs.every((id: unknown) => typeof id === "string") &&
          (typeof value.installedAt === "string" ||
            value.installedAt === null) &&
          typeof value.contentHash === "string",
      ),
    );
  } catch {
    return {};
  }
}
function write(value: Ledger) {
  localStorage.setItem(KEY, JSON.stringify(value));
}
function matches(value: Ownership | undefined, record: LocalSkillRecord) {
  return (
    value &&
    value.installedAt === record.installedAt &&
    value.contentHash === record.contentHash
  );
}
export function ownershipOf(record: LocalSkillRecord): Ownership {
  const value = record.skillId ? read()[record.skillId] : undefined;
  return record.status !== "PLATFORM_MODIFIED" && matches(value, record)
    ? value!
    : {
        manual: true,
        packs: [],
        installedAt: record.installedAt,
        contentHash: record.contentHash,
      };
}
export function claimPack(
  packId: string,
  record: LocalSkillRecord,
  newlyInstalled = false,
) {
  if (!record.skillId) return;
  const ledger = read();
  const value = newlyInstalled
    ? {
        manual: false,
        packs: [],
        installedAt: record.installedAt,
        contentHash: record.contentHash,
      }
    : ownershipOf(record);
  ledger[record.skillId] = {
    ...value,
    packs: [...new Set([...value.packs, packId])],
  };
  write(ledger);
}
export function markManual(record: LocalSkillRecord) {
  if (!record.skillId) return;
  const ledger = read();
  ledger[record.skillId] = { ...ownershipOf(record), manual: true };
  write(ledger);
}
export function forgetPack(packId: string) {
  const ledger = read();
  for (const value of Object.values(ledger)) {
    value.packs = value.packs.filter((id) => id !== packId);
    if (!value.packs.length) value.manual = true;
  }
  write(ledger);
}
export function forgetSkill(skillId: string) {
  const ledger = read();
  delete ledger[skillId];
  write(ledger);
}
export function departmentName(path: string[] = []) {
  return (
    (path[path.length - 1] || "")
      .split(/\s*[\\/／>＞]\s*/u)
      .filter(Boolean)
      .pop()
      ?.split(/\s*[-‐‑‒–—]\s*/u)
      .filter(Boolean)
      .pop() || ""
  );
}

/** A removed remote pack must never make an existing installation newly disposable. */
export function reconcilePackOwnership(validPackIds: string[]) {
  const valid = new Set(validPackIds);
  const ledger = read();
  let changed = false;
  for (const value of Object.values(ledger)) {
    const remaining = value.packs.filter((id) => valid.has(id));
    if (remaining.length !== value.packs.length) {
      value.packs = remaining;
      value.manual = true;
      changed = true;
    }
  }
  if (changed) write(ledger);
}

export function sameDepartment(left: string[], right: string[]) {
  return left.length > 0 && JSON.stringify(left) === JSON.stringify(right);
}

/** Capture every local copy and its ownership, not just the first scan result. */
export function uninstallSnapshot(
  records: LocalSkillRecord[],
  skillId: string,
) {
  return JSON.stringify(
    records
      .filter((record) => record.skillId === skillId)
      .map((record) => ({
        path: record.installPath,
        resolvedPath: record.resolvedPath,
        status: record.status,
        skillName: record.skillName,
        versionId: record.versionId,
        installedAt: record.installedAt,
        contentHash: record.contentHash,
        ownership: {
          ...ownershipOf(record),
          packs: [...ownershipOf(record).packs].sort(),
        },
      }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  );
}

export interface PackUninstallSelection {
  skillId: string;
  snapshot: string;
}
