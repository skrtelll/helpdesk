/** Страница списка, как её отдаёт backend (PageResponse). page — с нуля. */
export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** Fail fast вместо передачи undefined в таблицы при несовместимом ответе. */
export function isPage<T>(value: unknown): value is Page<T> {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<Page<T>>;
  return Array.isArray(p.content) && [p.page, p.size, p.totalElements, p.totalPages]
    .every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0);
}
