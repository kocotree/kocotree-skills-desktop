import type { Prisma } from "@prisma/client";
import { prisma } from "../db";

const packInclude = {
  updater: { select: { id: true, name: true } },
  items: {
    orderBy: { sortOrder: "asc" },
    where: { skill: { status: "PUBLISHED", latestVersionId: { not: null } } },
  },
} satisfies Prisma.DepartmentPackInclude;

export const departmentPackRepository = {
  list(departmentName?: string) {
    return prisma.departmentPack.findMany({
      where: departmentName ? { departmentName } : undefined,
      orderBy: { updatedAt: "desc" },
      include: packInclude,
    });
  },
  get(id: string) {
    return prisma.departmentPack.findUnique({
      where: { id },
      include: packInclude,
    });
  },
  save(
    id: string | null,
    userId: string,
    departmentName: string,
    departmentPath: string[],
    input: {
      name: string;
      description: string;
      skillIds: string[];
      expectedRevision?: number;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      const count = await tx.skill.count({
        where: {
          id: { in: input.skillIds },
          status: "PUBLISHED",
          latestVersionId: { not: null },
        },
      });
      if (count !== input.skillIds.length) throw new Error("INVALID_SKILLS");
      const data = {
        name: input.name,
        description: input.description,
        updatedBy: userId,
      };
      const items = input.skillIds.map((skillId, sortOrder) => ({
        skillId,
        sortOrder,
      }));
      if (id) {
        if (input.expectedRevision === undefined)
          throw new Error("PACK_CONFLICT");
        // Compare and increment under the same row lock as the membership update.
        const updated = await tx.departmentPack.updateMany({
          where: {
            id,
            revision: input.expectedRevision,
            departmentPath: { equals: departmentPath },
          },
          data: { ...data, revision: { increment: 1 } },
        });
        if (updated.count !== 1) throw new Error("PACK_CONFLICT");
        return tx.departmentPack.update({
          where: { id },
          data: { items: { deleteMany: {}, create: items } },
          include: packInclude,
        });
      }
      return tx.departmentPack.create({
        data: {
          ...data,
          departmentName,
          departmentPath,
          createdBy: userId,
          items: { create: items },
        },
        include: packInclude,
      });
    });
  },
  delete(id: string, departmentPath: string[]) {
    return prisma.departmentPack.deleteMany({
      where: { id, departmentPath: { equals: departmentPath } },
    });
  },
};
