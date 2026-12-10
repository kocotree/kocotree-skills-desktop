import type { FastifyPluginAsync } from "fastify";
import { failure, requireAuth, success } from "../http";
import {
  DepartmentPackError,
  departmentPackUuidPattern,
  departmentPackService as service,
} from "../services/department-pack.service";

export const departmentPackRoutes: FastifyPluginAsync = async (app) => {
  for (const method of ["GET", "POST", "PATCH", "DELETE"] as const) {
    const urls =
      method === "GET"
        ? ["/department-packs", "/department-packs/:packId"]
        : [
            method === "POST"
              ? "/department-packs"
              : "/department-packs/:packId",
          ];
    for (const url of urls)
      app.route({
        method,
        url,
        handler: async (request, reply) => {
          const auth = await requireAuth(request, reply);
          if (!auth) return;
          const id = (request.params as { packId?: string }).packId;
          if (id && !departmentPackUuidPattern.test(id))
            return failure(reply, 400, "INVALID_REQUEST", "部门包编号无效");
          try {
            if (method === "GET") {
              const query = request.query as {
                department?: string;
                q?: string;
              };
              if (
                (query.department !== undefined &&
                  typeof query.department !== "string") ||
                (query.q !== undefined && typeof query.q !== "string")
              )
                return failure(
                  reply,
                  400,
                  "INVALID_REQUEST",
                  "筛选条件必须是文本",
                );
              const result = id
                ? await service.get(id)
                : await service.list(query.department, query.q);
              return result
                ? success(result)
                : failure(reply, 404, "NOT_FOUND", "部门包不存在");
            }
            if (method === "DELETE") {
              await service.delete(id!, auth.user);
              return success({});
            }
            return success(
              await service.save(id ?? null, auth.user, request.body),
            );
          } catch (error) {
            if (error instanceof DepartmentPackError)
              return failure(
                reply,
                error.statusCode,
                error.code,
                error.message,
              );
            request.log.error(error, "部门包操作失败");
            return failure(
              reply,
              500,
              "DEPARTMENT_PACK_FAILED",
              "部门包操作失败，请重试",
            );
          }
        },
      });
  }
};
