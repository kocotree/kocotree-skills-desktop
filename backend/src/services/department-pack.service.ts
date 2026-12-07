import { departmentPackRepository as repository } from "../repositories/department-pack.repository";
import { catalogService, getDepartmentDisplayName } from "./catalog.service";

export class DepartmentPackError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const departmentPackUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Actor = { id: string; role: string; departmentPath: string[] };
type PackRecord = Awaited<ReturnType<typeof repository.list>>[number];
const invalid = (message: string): never => {
  throw new DepartmentPackError(400, "INVALID_REQUEST", message);
};

async function toDtos(rows: PackRecord[]) {
  const ids = [
    ...new Set(rows.flatMap((row) => row.items.map((item) => item.skillId))),
  ];
  const details = new Map(
    (await catalogService.getSkillSummaries(ids)).map((skill) => [
      skill.id,
      skill,
    ]),
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    departmentName: row.departmentName,
    departmentPath: row.departmentPath,
    revision: row.revision,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updater,
    skills: row.items.flatMap((item) => {
      const skill = details.get(item.skillId);
      return skill
        ? [
            {
              ...skill,
              slug: skill.skillName,
              departmentName: getDepartmentDisplayName(
                skill.owner.departmentPath,
              ),
            },
          ]
        : [];
    }),
  }));
}

export const departmentPackService = {
  async list(department?: string, q?: string) {
    const rows = await toDtos(await repository.list(department));
    return rows.filter(
      (row) =>
        !q ||
        [row.name, row.description, ...row.skills.map((s) => s.displayName)]
          .join(" ")
          .toLocaleLowerCase()
          .includes(q.toLocaleLowerCase()),
    );
  },
  async get(id: string) {
    const row = await repository.get(id);
    if (!row) throw new DepartmentPackError(404, "NOT_FOUND", "部门包不存在");
    return (await toDtos([row]))[0];
  },
  async authorize(id: string, actor: Actor) {
    const pack = await repository.get(id);
    if (!pack) throw new DepartmentPackError(404, "NOT_FOUND", "部门包不存在");
    if (
      actor.role !== "ADMIN" &&
      (!pack.departmentPath.length ||
        JSON.stringify(pack.departmentPath) !==
          JSON.stringify(actor.departmentPath))
    ) {
      throw new DepartmentPackError(
        403,
        "FORBIDDEN",
        "仅本部门成员可编辑或删除该部门包；历史包归属未确认时仅管理员可维护",
      );
    }
    return pack;
  },
  async save(id: string | null, actor: Actor, body: unknown) {
    const existing = id ? await this.authorize(id, actor) : null;
    const department =
      existing?.departmentName ??
      getDepartmentDisplayName(actor.departmentPath);
    if (!department) invalid("请先完善账号所属部门");
    if (!body || typeof body !== "object" || Array.isArray(body))
      invalid("请求内容必须是 JSON 对象");
    const data = body as Record<string, unknown>;
    if (
      typeof data.name !== "string" ||
      !data.name.trim() ||
      [...data.name.trim()].length > 32
    )
      invalid("包名称须为 1 至 32 字");
    if (
      data.description !== undefined &&
      (typeof data.description !== "string" ||
        [...data.description].length > 500)
    )
      invalid("简介须为不超过 500 字的文本");
    if (
      !Array.isArray(data.skillIds) ||
      !data.skillIds.length ||
      data.skillIds.some(
        (id) => typeof id !== "string" || !departmentPackUuidPattern.test(id),
      )
    )
      invalid("请选择已发布的 Skill");
    if (
      id &&
      (typeof data.expectedRevision !== "number" ||
        !Number.isSafeInteger(data.expectedRevision) ||
        data.expectedRevision < 0)
    )
      invalid("缺少有效的部门包版本，请重新打开编辑窗口");
    const input = {
      name: (data.name as string).trim(),
      description: (data.description as string | undefined) ?? "",
      skillIds: [...new Set(data.skillIds as string[])],
      expectedRevision: data.expectedRevision as number | undefined,
    };
    try {
      const saved = await repository.save(
        id,
        actor.id,
        department,
        existing?.departmentPath ?? actor.departmentPath,
        input,
      );
      return (await toDtos([saved]))[0];
    } catch (error) {
      if (error instanceof Error && error.message === "INVALID_SKILLS")
        invalid("包含不存在或未发布的 Skill，请重新选择");
      if (error instanceof Error && error.message === "PACK_CONFLICT")
        throw new DepartmentPackError(
          409,
          "PACK_CONFLICT",
          "部门包已被其他成员修改或删除。草稿已保留，请重新打开编辑窗口后合并修改",
        );
      throw error;
    }
  },
  async delete(id: string, actor: Actor) {
    const pack = await this.authorize(id, actor);
    const result = await repository.delete(id, pack.departmentPath);
    if (!result.count)
      throw new DepartmentPackError(
        409,
        "PACK_CONFLICT",
        "部门包归属已变更或已被删除，请刷新列表",
      );
  },
};
