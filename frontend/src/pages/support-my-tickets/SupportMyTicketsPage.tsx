"use client";

import { useState } from "react";
import { Button, Select, Space, Typography } from "antd";
import { Protected } from "@/features/auth";
import { listMyTickets, STATUSES, STATUS_LABEL, TicketTable, type TicketStatus } from "@/entities/ticket";
import { useAsync } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState, PageContainer } from "@/shared/ui";
import { ROUTES } from "@/shared/config";

function MyTicketsContent() {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [sort, setSort] = useState("createdAt,desc");
  const { data, error, loading, reload } = useAsync(
    () => listMyTickets({ page, size: 10, status: status || undefined, sort }),
    [page, status, sort],
  );

  return (
    <PageContainer width="wide">
      <Typography.Title level={3}>Мои заявки в работе</Typography.Title>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select<TicketStatus | ""> aria-label="Статус заявки" value={status} options={[{ value: "", label: "Все открытые" }, ...STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))]}
          style={{ width: 190 }} onChange={(v) => { setStatus(v); setPage(0); }} />
        <Select<string> aria-label="Сортировка" value={sort} options={[{ value: "createdAt,desc", label: "Сначала новые" }, { value: "createdAt,asc", label: "Сначала старые" }, { value: "updatedAt,desc", label: "Недавно обновлённые" }]}
          style={{ width: 210 }} onChange={(v) => { setSort(v); setPage(0); }} />
        <Button onClick={reload} loading={loading}>Обновить</Button>
      </Space>
      {loading && !data ? <LoadingState /> : error ? <ErrorState error={error} onRetry={reload} /> :
        !data || data.totalElements === 0 ? <EmptyState description="Нет назначенных вам заявок по выбранным условиям" /> :
        <TicketTable data={data} loading={loading} onPageChange={setPage} ticketHref={ROUTES.supportTicket} />}
    </PageContainer>
  );
}

export function SupportMyTicketsPage() {
  return <Protected roles={["SUPPORT", "ADMIN"]}><MyTicketsContent /></Protected>;
}
