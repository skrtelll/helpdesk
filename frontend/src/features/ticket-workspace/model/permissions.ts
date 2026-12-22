import type { Ticket, TicketStatus } from "@/entities/ticket";
import type { User } from "@/entities/user";

export function isTerminal(status: TicketStatus): boolean {
  return status === "CLOSED" || status === "CANCELLED";
}

/** PATCH /status принимает только переходы actionFor (TicketStateMachine). */
export function staffStatusOptions(status: TicketStatus): TicketStatus[] {
  switch (status) {
    case "IN_PROGRESS": return ["WAITING_FOR_USER", "RESOLVED"];
    case "WAITING_FOR_USER":
    case "RESOLVED": return ["IN_PROGRESS"];
    default: return [];
  }
}

/** Проверки для UX. Backend всё равно проверяет роль, автора, статус и version. */
export function ticketPermissions(user: Pick<User, "id" | "role">, ticket: Ticket) {
  const staff = user.role === "SUPPORT" || user.role === "ADMIN";
  const admin = user.role === "ADMIN";
  const terminal = isTerminal(ticket.status);
  const authorOrAdmin = admin || (user.role === "USER" && ticket.author.id === user.id);
  return {
    staff,
    canComment: !terminal && (staff || ticket.author.id === user.id),
    canEdit: staff && !terminal,
    canAssign: admin && !terminal,
    canTake: staff && ticket.status === "NEW" && ticket.assignee === null,
    canCancel: authorOrAdmin && ticket.status === "NEW" && ticket.assignee === null,
    canClose: authorOrAdmin && ticket.status === "RESOLVED",
    statusOptions: staff && !terminal ? staffStatusOptions(ticket.status) : [],
  };
}

export type TicketPermissions = ReturnType<typeof ticketPermissions>;
