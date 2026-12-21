import { apiRequest, pageRequest, type Page } from "@/shared/api";
import type { User, UserRole } from "../model/types";

export interface AdminUserQuery {
  page?: number;
  size?: number;
  role?: UserRole;
  enabled?: boolean;
  search?: string;
}

export function listAdminUsers(q: AdminUserQuery = {}): Promise<Page<User>> {
  return pageRequest<User>("/admin/users", { ...q, sort: "createdAt,desc" });
}

export function changeUserRole(id: string, role: UserRole): Promise<User> {
  return apiRequest<User>("PATCH", `/admin/users/${encodeURIComponent(id)}/role`, { body: { role } });
}

export function changeUserEnabled(id: string, enabled: boolean): Promise<User> {
  return apiRequest<User>("PATCH", `/admin/users/${encodeURIComponent(id)}/enabled`, { body: { enabled } });
}
