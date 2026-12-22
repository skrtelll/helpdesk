import { ApiError, apiRequest } from "@/shared/api";
import type { AdminCategory, CategoryInput, CategoryUpdate } from "../model/types";

export async function listAdminCategories(): Promise<AdminCategory[]> {
  const categories = await apiRequest<AdminCategory[]>("GET", "/admin/categories");
  if (!Array.isArray(categories)) throw new ApiError(0, "INVALID_RESPONSE", "Сервер вернул некорректный список категорий");
  return categories;
}

export function createCategory(input: CategoryInput): Promise<AdminCategory> {
  return apiRequest<AdminCategory>("POST", "/admin/categories", { body: input });
}

export function updateCategory(id: string, input: CategoryUpdate): Promise<AdminCategory> {
  return apiRequest<AdminCategory>("PATCH", `/admin/categories/${encodeURIComponent(id)}`, { body: input });
}

export function changeCategoryActive(id: string, active: boolean): Promise<AdminCategory> {
  return apiRequest<AdminCategory>("PATCH", `/admin/categories/${encodeURIComponent(id)}/active`, { body: { active } });
}
