import { ApiError, getSession } from "@/shared/api";
import { getTicket, takeTicketVersion } from "@/entities/ticket";

/**
 * POST /tickets/{id}/take (SUPPORT/ADMIN, документация п. 7.3, 12): атомарно берёт свободную заявку.
 * Тело — { version }. В списках заявок поля version нет, поэтому актуальная версия читается перед вызовом.
 * Ожидаемые ошибки: 409 ALREADY_ASSIGNED, 409 INVALID_STATUS_TRANSITION, 409 VERSION_CONFLICT.
 */
export async function takeTicket(id: string): Promise<void> {
  const session = getSession();
  const { version } = await getTicket(id);
  if (getSession() !== session) throw new ApiError(401, "SESSION_CHANGED", "Сессия изменилась. Повторите действие");
  await takeTicketVersion(id, version);
}
