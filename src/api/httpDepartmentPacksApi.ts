import type { AuthenticatedHttpClient } from "./httpClient";
import type { DepartmentPackDto, CreateDepartmentPackInput } from "./contracts";
export class HttpDepartmentPacksApi {
  constructor(private readonly http: AuthenticatedHttpClient) {}
  list(department = "", q = "") {
    return this.http.request<DepartmentPackDto[]>(
      `/api/department-packs?${new URLSearchParams({ department, q })}`,
    );
  }
  get(id: string) {
    return this.http.request<DepartmentPackDto>(
      `/api/department-packs/${encodeURIComponent(id)}`,
    );
  }
  save(
    id: string | null,
    input: CreateDepartmentPackInput & { expectedRevision?: number },
  ) {
    return this.http.request<DepartmentPackDto>(
      `/api/department-packs${id ? `/${encodeURIComponent(id)}` : ""}`,
      { method: id ? "PATCH" : "POST", body: JSON.stringify(input) },
    );
  }
  delete(id: string) {
    return this.http.request(
      `/api/department-packs/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  }
}
