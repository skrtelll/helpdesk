"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Descriptions, Space, Typography } from "antd";
import { formatDate, getTicket, listTicketComments, listTicketHistory, TicketPriorityTag, TicketStatusTag, type Ticket } from "@/entities/ticket";
import { useSession, type User } from "@/entities/user";
import { ApiError, errorText } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { useAsync } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState, PageContainer } from "@/shared/ui";
import { ticketPermissions } from "../model/permissions";
import type { RunTicketMutation } from "../model/mutation";
import { TicketActions } from "./TicketActions";
import { TicketComments, COMMENTS_PAGE_SIZE } from "./TicketComments";
import { TicketHistory } from "./TicketHistory";

/** Перезагрузка карточки ожидается после мутации: нельзя повторно отправить старую version. */
function useTicketRecord(id: string) {
  const [ticket, setTicket] = useState<Ticket>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError(undefined);
    try {
      const data = await getTicket(id);
      if (request === generation.current) setTicket(data);
    } catch (e) {
      if (request === generation.current) {
        setError(e);
        // Ошибка доступа/видимости: прежние данные больше не показываем.
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) setTicket(undefined);
      }
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
    return () => { generation.current++; };
  }, [refresh]);

  return { ticket, loading, error, refresh };
}

type RecordState = ReturnType<typeof useTicketRecord>;

function TicketBody({ ticket, record, user }: { ticket: Ticket; record: RecordState; user: User }) {
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const comments = useAsync(() => listTicketComments(ticket.id, page, COMMENTS_PAGE_SIZE), [ticket.id, page]);
  const history = useAsync(() => listTicketHistory(ticket.id), [ticket.id]);
  const permissions = ticketPermissions(user, ticket);
  const disabled = busy || record.loading || record.error !== undefined;

  function refreshRelated() {
    comments.reload();
    history.reload();
  }
  const run: RunTicketMutation = async (request, success) => {
    if (lock.current || disabled) return false;
    lock.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await request();
      setNotice({ type: "success", text: success });
      refreshRelated();
      // USER-ответ может автоматически изменить статус; другие операции меняют version.
      await record.refresh();
      return true;
    } catch (e) {
      const conflict = e instanceof ApiError && e.status === 409;
      setNotice({ type: "error", text: conflict ? `${errorText(e)}. Проверьте обновлённые данные перед повтором.` : errorText(e) });
      if (conflict || (e instanceof ApiError && [403, 404].includes(e.status))) {
        refreshRelated();
        await record.refresh();
      }
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return <Space direction="vertical" size={16} style={{ display: "flex" }}>
    {notice && <Alert type={notice.type} showIcon closable message={notice.text} onClose={() => setNotice(null)} />}
    {record.error !== undefined && <Alert type="warning" showIcon message="Не удалось обновить заявку. Действия временно недоступны."
      description={errorText(record.error)} action={<Button size="small" onClick={() => void record.refresh()}>Повторить</Button>} />}
    <Card title={`${ticket.number} · ${ticket.title}`} extra={<Button size="small" loading={record.loading} disabled={busy}
      onClick={() => { refreshRelated(); void record.refresh(); }}>Обновить</Button>}>
      <Descriptions column={{ xs: 1, sm: 2 }} items={[
        { key: "status", label: "Статус", children: <TicketStatusTag status={ticket.status} /> },
        { key: "priority", label: "Приоритет", children: <TicketPriorityTag priority={ticket.priority} /> },
        { key: "category", label: "Категория", children: ticket.category.name },
        { key: "assignee", label: "Исполнитель", children: ticket.assignee?.displayName ?? "Не назначен" },
        { key: "author", label: "Автор", children: ticket.author.displayName },
        { key: "created", label: "Создана", children: formatDate(ticket.createdAt) },
        { key: "updated", label: "Обновлена", children: formatDate(ticket.updatedAt) },
        ...(ticket.resolvedAt ? [{ key: "resolved", label: "Решена", children: formatDate(ticket.resolvedAt) }] : []),
        ...(ticket.closedAt ? [{ key: "closed", label: "Закрыта", children: formatDate(ticket.closedAt) }] : []),
        ...(ticket.cancelledAt ? [{ key: "cancelled", label: "Отменена", children: formatDate(ticket.cancelledAt) }] : []),
      ]} />
      <Typography.Title level={5}>Описание</Typography.Title>
      <Typography.Paragraph style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{ticket.description}</Typography.Paragraph>
    </Card>
    {/* При новом version сбрасываем старые выборы действий, но не черновик комментария. */}
    <TicketActions key={ticket.version} ticket={ticket} permissions={permissions} disabled={disabled} run={run} />
    <TicketComments ticket={ticket} permissions={permissions} disabled={disabled} comments={comments} page={page} setPage={setPage} run={run} />
    <TicketHistory ticket={ticket} history={history} disabled={disabled} />
  </Space>;
}

export function TicketWorkspace({ id, support = false }: { id: string; support?: boolean }) {
  const { user } = useSession();
  const record = useTicketRecord(id);
  return (
    <PageContainer width="wide">
      <Space wrap style={{ marginBottom: 16 }}>
        <Link href={ROUTES.tickets}>← К списку заявок</Link>
        {support && <><Link href={ROUTES.queue}>Очередь</Link><Link href={ROUTES.myTickets}>Мои в работе</Link></>}
      </Space>
      {record.ticket && user ? <TicketBody ticket={record.ticket} record={record} user={user} /> :
        record.loading ? <LoadingState /> : record.error instanceof ApiError && record.error.status === 404 ? <EmptyState description="Заявка не найдена" /> :
        record.error !== undefined ? <ErrorState error={record.error} onRetry={() => void record.refresh()} /> : <EmptyState description="Заявка не найдена" />}
    </PageContainer>
  );
}
