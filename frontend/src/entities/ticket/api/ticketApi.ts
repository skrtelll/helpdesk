import { ApiError, apiRequest, pageRequest, type Page } from "@/shared/api";
import type { Ticket, TicketPriority, TicketStatus, TicketSummary, TicketComment, TicketHistoryEvent } from "../model/types";

export interface TicketQuery {
  page?: number; // с 0
  size?: number; // не больше 100
  priority?: TicketPriority;
  category?: string; // categories.code
  /** "поле,направление"; поля: createdAt, updatedAt, priority, status, number, title */
  sort?: string;
  /** GET /tickets и GET /support/my-tickets */
  status?: TicketStatus;
  /** GET /tickets: поиск по номеру заявки и теме. */
  search?: string;
  /** только GET /support/queue */
  unassigned?: boolean;
}

/** GET /tickets: USER получает только свои заявки, SUPPORT/ADMIN — все (документация, п. 7.3). */
export function listTickets(q: TicketQuery = {}): Promise<Page<TicketSummary>> {
  return pageRequest<TicketSummary>("/tickets", { page: q.page, size: q.size, status: q.status, priority: q.priority, category: q.category, search: q.search?.trim() || undefined, sort: q.sort });
}

/**
 * GET /support/queue (SUPPORT/ADMIN, п. 7.6): активные заявки. Без `sort` порядок задаёт backend:
 * приоритет по убыванию, затем старые первыми.
 */
export function listQueue(q: TicketQuery = {}): Promise<Page<TicketSummary>> {
  return pageRequest<TicketSummary>("/support/queue", { page: q.page, size: q.size, priority: q.priority, category: q.category, unassigned: q.unassigned, sort: q.sort });
}

export function getTicket(id: string): Promise<Ticket> {
  return apiRequest<Ticket>("GET", `/tickets/${encodeURIComponent(id)}`);
}

/** POST /tickets: клиент передаёт только title и description (BR-003, SEC-005). */
export function createTicket(input: { title: string; description: string }): Promise<Ticket> {
  return apiRequest<Ticket>("POST", "/tickets", { body: input });
}

/** Без status backend возвращает открытые заявки текущего исполнителя. */
export function listMyTickets(q: Pick<TicketQuery, "page" | "size" | "status" | "sort"> = {}): Promise<Page<TicketSummary>> {
  return pageRequest<TicketSummary>("/support/my-tickets", { page: q.page, size: q.size, status: q.status, sort: q.sort });
}

/** Количество всех критичных заявок в очереди, независимо от текущих фильтров экрана. */
export async function getCriticalQueueCount(): Promise<number> {
  const page = await listQueue({ page: 0, size: 1, priority: "CRITICAL" });
  return page.totalElements;
}

function ticketPath(id: string, operation: string): string {
  return `/tickets/${encodeURIComponent(id)}/${operation}`;
}

export function takeTicketVersion(id: string, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("POST", ticketPath(id, "take"), { body: { version } });
}

export function cancelTicket(id: string, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("POST", ticketPath(id, "cancel"), { body: { version } });
}

export function closeTicket(id: string, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("POST", ticketPath(id, "close"), { body: { version } });
}

export function changeTicketStatus(id: string, status: TicketStatus, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("PATCH", ticketPath(id, "status"), { body: { status, version } });
}

export function changeTicketPriority(id: string, priority: TicketPriority, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("PATCH", ticketPath(id, "priority"), { body: { priority, version } });
}

export function changeTicketCategory(id: string, categoryCode: string, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("PATCH", ticketPath(id, "category"), { body: { categoryCode, version } });
}

export function assignTicket(id: string, assigneeId: string, version: number): Promise<Ticket> {
  return apiRequest<Ticket>("POST", ticketPath(id, "assign"), { body: { assigneeId, version } });
}

export function listTicketComments(id: string, page = 0, size = 20): Promise<Page<TicketComment>> {
  return pageRequest<TicketComment>(ticketPath(id, "comments"), { page, size });
}

export function addTicketComment(id: string, text: string, internal: boolean = false): Promise<TicketComment> {
  return apiRequest<TicketComment>("POST", ticketPath(id, "comments"), { body: { text, internal } });
}

export async function listTicketHistory(id: string): Promise<TicketHistoryEvent[]> {
  const history = await apiRequest<TicketHistoryEvent[]>("GET", ticketPath(id, "history"));
  if (!Array.isArray(history)) throw new ApiError(0, "INVALID_RESPONSE", "Сервер вернул некорректную историю заявки");
  return history;
}
