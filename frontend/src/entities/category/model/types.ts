/** Активная категория (GET /categories). */
export interface Category {
  code: string;
  name: string;
  description: string | null;
}

/** Все категории, включая неактивные (GET /admin/categories). */
export interface AdminCategory extends Category {
  id: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryInput {
  code: string;
  name: string;
  description: string | null;
}

export type CategoryUpdate = Pick<CategoryInput, "name" | "description">;
