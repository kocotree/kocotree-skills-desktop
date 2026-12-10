import {
  SkillApiError,
  type CreateDepartmentPackInput,
  type DepartmentPackDto,
  type SkillSummaryDto,
  type UserDto,
} from "./contracts";
import { departmentName, sameDepartment } from "./departmentPackOwnership";
export class MockDepartmentPacksApi {
  constructor(
    private packs: DepartmentPackDto[],
    private readonly user: () => UserDto | null,
    private readonly skills: () => SkillSummaryDto[],
  ) {}
  private actor() {
    const user = this.user();
    if (!user) throw new SkillApiError("UNAUTHENTICATED", "请先登录");
    return user;
  }
  async list(department = "", q = "") {
    this.actor();
    return structuredClone(
      this.packs.map((p) => ({
        ...p,
        skills: p.skills.filter((s) =>
          this.skills().some(
            (item) => item.id === s.id && item.status === "ACTIVE",
          ),
        ),
      })),
    )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .filter(
        (p) =>
          (!department || p.departmentName === department) &&
          `${p.name} ${p.description} ${p.skills.map((s) => s.displayName).join(" ")}`
            .toLowerCase()
            .includes(q.toLowerCase()),
      );
  }
  async get(id: string) {
    const pack = (await this.list()).find((p) => p.id === id);
    if (!pack) throw new SkillApiError("NOT_FOUND", "部门包不存在");
    return pack;
  }
  async save(
    id: string | null,
    input: CreateDepartmentPackInput & { expectedRevision?: number },
  ) {
    const actor = this.actor();
    const existing = id ? await this.get(id) : null;
    if (
      existing &&
      actor.role !== "ADMIN" &&
      !sameDepartment(existing.departmentPath, actor.departmentPath)
    )
      throw new SkillApiError("FORBIDDEN", "仅本部门成员可编辑或删除该部门包");
    if (
      existing &&
      input.expectedRevision !==
        this.packs.find((pack) => pack.id === id)?.revision
    )
      throw new SkillApiError(
        "PACK_CONFLICT",
        "部门包已被其他成员修改，请重新打开编辑窗口后合并修改",
      );
    if ([...input.description].length > 500)
      throw new SkillApiError("INVALID_REQUEST", "简介须为不超过 500 字的文本");
    if (
      !input.name.trim() ||
      [...input.name.trim()].length > 32 ||
      !input.skillIds.length ||
      (!existing && !departmentName(actor.departmentPath))
    )
      throw new SkillApiError(
        "INVALID_REQUEST",
        "请填写部门、包名称并选择 Skill",
      );
    const skills = [...new Set(input.skillIds)].map((id) => {
      const skill = this.skills().find(
        (s) => s.id === id && s.status === "ACTIVE",
      );
      if (!skill)
        throw new SkillApiError("INVALID_REQUEST", "Skill 不存在或未发布");
      return {
        ...skill,
        slug: skill.skillName,
        departmentName: departmentName(skill.owner.departmentPath),
      };
    });
    const now = new Date().toISOString();
    const pack: DepartmentPackDto = {
      id: id ?? crypto.randomUUID(),
      departmentPath: [...(existing?.departmentPath ?? actor.departmentPath)],
      revision: existing ? existing.revision + 1 : 0,
      name: input.name.trim(),
      description: input.description,
      departmentName:
        existing?.departmentName ?? departmentName(actor.departmentPath),
      skills,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      updatedBy: { id: actor.id, name: actor.name },
    };
    this.packs = [...this.packs.filter((p) => p.id !== id), pack];
    return structuredClone(pack);
  }
  async delete(id: string) {
    const actor = this.actor();
    const pack = await this.get(id);
    if (
      actor.role !== "ADMIN" &&
      !sameDepartment(pack.departmentPath, actor.departmentPath)
    )
      throw new SkillApiError("FORBIDDEN", "仅本部门成员可编辑或删除该部门包");
    this.packs = this.packs.filter((p) => p.id !== id);
  }
}
