"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Button, Input, Select, Space, Typography } from "antd";
import { Protected } from "@/features/auth";
import { listCategories } from "@/entities/category";
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, TicketTable, listTickets, type TicketPriority, type TicketStatus } from "@/entities/ticket";
import { isStaff, useSession } from "@/entities/user";
import { ROUTES } from "@/shared/config";
import { useAsync } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState, PageContainer } from "@/shared/ui";

const PAGE_SIZE = 10;
const DEFAULT_SORT = "createdAt,desc";
const SORT_OPTIONS = [
  { value: DEFAULT_SORT, label: "Сначала новые" },
  { value: "createdAt,asc", label: "Сначала старые" },
  { value: "updatedAt,desc", label: "Недавно обновлённые" },
  { value: "updatedAt,asc", label: "Давно обновлённые" },
  { value: "title,asc", label: "Тема: А → Я" },
  { value: "title,desc", label: "Тема: Я → А" },
];

function TicketListContent() {
  const { user } = useSession();
  const staff = !!user && isStaff(user.role);
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<TicketStatus | undefined>();
  const [priority, setPriority] = useState<TicketPriority | undefined>();
  const [category, setCategory] = useState<string | undefined>();
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  const categories = useAsync(listCategories, []);
  const { data, error, loading, reload } = useAsync(
    () => listTickets({ page, size: PAGE_SIZE, status, priority, category, search, sort }),
    [page, status, priority, category, search, sort],
  );
  const filtered = status !== undefined || priority !== undefined || category !== undefined || search !== "";
  function reset() {
    setStatus(undefined); setPriority(undefined); setCategory(undefined); setSort(DEFAULT_SORT); setSearchInput(""); setSearch(""); setPage(0);
  }
  const createButton = <Link href={ROUTES.ticketNew}><Button type="primary">Создать заявку</Button></Link>;

  let content;
  if (loading && !data) content = <LoadingState />;
  else if (error) content = <ErrorState error={error} onRetry={reload} />;
  else if (!data || data.totalElements === 0) content = (
    <EmptyState description={filtered ? "Заявок по выбранным фильтрам нет" : "Заявок пока нет"} action={filtered ? <Button onClick={reset}>Сбросить фильтры</Button> : createButton} />
  );
  else content = <TicketTable data={data} loading={loading} onPageChange={setPage} ticketHref={staff ? ROUTES.supportTicket : ROUTES.ticket} />;

  return (
    <PageContainer width="wide">
      <Space wrap style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
        <Typography.Title level={3} style={{ margin: 0 }}>{staff ? "Все заявки" : "Мои заявки"}</Typography.Title>
        {createButton}
      </Space>
      {categories.error !== undefined && (
        <Alert type="warning" showIcon message="Не удалось загрузить категории" action={<Button size="small" onClick={categories.reload}>Повторить</Button>} style={{ marginBottom: 16 }} />
      )}
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search
          aria-label="Поиск заявок по номеру или теме"
          placeholder="Номер заявки или тема"
          allowClear
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          style={{ width: 260 }}
        />
        <Select<TicketStatus> allowClear aria-label="Статус заявки" placeholder="Все статусы" value={status} style={{ width: 180 }}
          options={STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))} onChange={(v) => { setStatus(v); setPage(0); }} />
        <Select<TicketPriority> allowClear aria-label="Приоритет заявки" placeholder="Все приоритеты" value={priority} style={{ width: 170 }}
          options={PRIORITIES.map((value) => ({ value, label: PRIORITY_LABEL[value] }))} onChange={(v) => { setPriority(v); setPage(0); }} />
        <Select<string> allowClear aria-label="Категория заявки" placeholder="Все категории" value={category} style={{ width: 190 }}
          loading={categories.loading} options={(categories.data ?? []).map((c) => ({ value: c.code, label: c.name }))} onChange={(v) => { setCategory(v); setPage(0); }} />
        <Select<string> aria-label="Сортировка" value={sort} options={SORT_OPTIONS} style={{ width: 210 }} onChange={(v) => { setSort(v); setPage(0); }} />
        <Button onClick={reset} disabled={!filtered && sort === DEFAULT_SORT && searchInput === ""}>Сбросить</Button>
        <Button onClick={reload} loading={loading}>Обновить</Button>
      </Space>
      {content}
    </PageContainer>
  );
}

export function TicketListPage() {
  return <Protected><TicketListContent /></Protected>;
}
