"use client";

import { Button, Card, Timeline, Typography } from "antd";
import { STATUS_LABEL, PRIORITY_LABEL, formatDate, type TicketHistoryEvent, type Ticket, type TicketStatus, type TicketPriority, type HistoryEventType } from "@/entities/ticket";
import type { AsyncState } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui";

const EVENT_LABEL: Record<HistoryEventType, string> = {
  TICKET_CREATED: "Заявка создана",
  STATUS_CHANGED: "Изменён статус",
  PRIORITY_CHANGED: "Изменён приоритет",
  CATEGORY_CHANGED: "Изменена категория",
  ASSIGNEE_CHANGED: "Изменён исполнитель",
  COMMENT_ADDED: "Добавлен комментарий",
  TICKET_RESOLVED: "Заявка решена",
  TICKET_REOPENED: "Заявка возвращена в работу",
  TICKET_CLOSED: "Заявка закрыта",
  TICKET_CANCELLED: "Заявка отменена",
};

function eventDetail(event: TicketHistoryEvent, ticket: Ticket): string | undefined {
  const { eventType, oldValue, newValue } = event;
  const pair = (format: (value: string) => string) => `${oldValue == null ? "—" : format(oldValue)} → ${newValue == null ? "—" : format(newValue)}`;
  switch (eventType) {
    case "STATUS_CHANGED": return pair((value) => STATUS_LABEL[value as TicketStatus] ?? value);
    case "PRIORITY_CHANGED": return pair((value) => PRIORITY_LABEL[value as TicketPriority] ?? value);
    case "CATEGORY_CHANGED": return pair((value) => value === ticket.category.code ? ticket.category.name : value);
    case "ASSIGNEE_CHANGED":
      // Сервис отдаёт UUID, а не исторические имена; не показываем необъяснимые ID.
      return newValue === ticket.assignee?.id ? ticket.assignee.displayName : undefined;
    default: return undefined;
  }
}

export function TicketHistory({ ticket, history, disabled }: { ticket: Ticket; history: AsyncState<TicketHistoryEvent[]>; disabled: boolean }) {
  return (
    <Card title="История заявки" extra={<Button size="small" onClick={history.reload} loading={history.loading} disabled={disabled}>Обновить</Button>}>
      {history.loading && !history.data ? <LoadingState /> : history.error ? <ErrorState error={history.error} onRetry={history.reload} /> :
        !history.data?.length ? <EmptyState description="История пока пуста" /> :
        <Timeline items={[...history.data].reverse().map((event) => {
          const detail = eventDetail(event, ticket);
          return { children: <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, minWidth: 0 }}>
            <Typography.Text strong style={{ display: "block", whiteSpace: "normal", overflowWrap: "anywhere" }}>
              {EVENT_LABEL[event.eventType] ?? event.eventType}
            </Typography.Text>
            {detail && <div style={{ maxWidth: "100%", whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.5 }}>{detail}</div>}
            <Typography.Text type="secondary" style={{ display: "block", maxWidth: "100%", whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.5 }}>
              {event.changedBy?.displayName ?? "Система"} · {formatDate(event.createdAt)}
            </Typography.Text>
          </div> };
        })} />}
    </Card>
  );
}
