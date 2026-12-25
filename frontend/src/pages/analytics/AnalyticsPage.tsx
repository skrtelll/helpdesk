"use client";

import { useState } from "react";
import { Alert, Button, Card, Drawer, Input, Select, Space, Statistic, Table, Tabs, Typography } from "antd";
import { Protected } from "@/features/auth";
import { apiRequest, pageRequest } from "@/shared/api";
import { useAsync } from "@/shared/lib";
import type { AsyncState } from "@/shared/lib/useAsync";
import { EmptyState, ErrorState, LoadingState, PageContainer } from "@/shared/ui";

type Timestamp = string | number;
type Metrics = {
  date: string;
  tickets_created: number;
  tickets_resolved: number;
  tickets_closed: number;
  open_tickets: number | null;
  critical_tickets: number | null;
  avg_resolution_time_seconds: number | null;
};
type Agent = {
  date: string;
  support_agent_id: string;
  display_name: string;
  assigned_count: number;
  resolved_count: number;
  active_tickets: number | null;
  avg_resolution_time_seconds: number | null;
};
type Ticket = {
  ticket_id: string;
  ticket_number: string | null;
  status: string;
  priority: string;
  category: string;
  assignee: string | null;
  created_at: Timestamp;
  resolved_at: Timestamp | null;
  closed_at: Timestamp | null;
  resolution_time_seconds: number | null;
};
type Details = {
  ticket: Ticket;
  comments: number;
  events: { event_id: string; event_type: string; field_name: string | null; created_at: Timestamp }[];
};
type Overview = { loadedThrough: Timestamp | null; days: Metrics[] };
type DateBy = "created" | "resolved" | "closed";

const labels: Record<string, string> = {
  NEW: "Новая", IN_PROGRESS: "В работе", WAITING_FOR_USER: "Ждёт ответа",
  RESOLVED: "Решена", CLOSED: "Закрыта", CANCELLED: "Отменена",
  LOW: "Низкий", MEDIUM: "Средний", HIGH: "Высокий", CRITICAL: "Критичный",
};
const stateOptions = ["NEW", "IN_PROGRESS", "WAITING_FOR_USER", "RESOLVED", "CLOSED", "CANCELLED"];
const priorityOptions = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const options = (values: string[]) => values.map((value) => ({ value, label: labels[value] }));
const displayTime = (value: Timestamp | null) => value === null ? "—" : new Date(value).toLocaleString("ru-RU");
const duration = (value: number | null) => value === null ? "—" : `${Math.round(value / 60)} мин`;
const snapshot = (value: number | null) => value ?? "Нет снимка";

function Result<T>({ state, children }: { state: AsyncState<T>; children: (value: NonNullable<T>) => React.ReactNode }) {
  if (state.loading) return <LoadingState />;
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  return state.data != null ? children(state.data) : <EmptyState description="Данных пока нет" />;
}

function TicketDetails({ id }: { id: string }) {
  const request = useAsync(() => apiRequest<Details>("GET", `/analytics/tickets/${encodeURIComponent(id)}`), [id]);
  return <Result state={request}>{({ ticket, events, comments }) => (
    <Space direction="vertical" style={{ width: "100%" }}>
      <Typography.Title level={4}>{ticket.ticket_number ?? ticket.ticket_id}</Typography.Title>
      <Typography.Text>{labels[ticket.status]} · {labels[ticket.priority]} · {ticket.category}</Typography.Text>
      <Typography.Text>Исполнитель: {ticket.assignee ?? "Не назначен"}</Typography.Text>
      <Typography.Text>Создана: {displayTime(ticket.created_at)}</Typography.Text>
      <Typography.Text>Решена: {displayTime(ticket.resolved_at)}</Typography.Text>
      <Typography.Text>Закрыта: {displayTime(ticket.closed_at)}</Typography.Text>
      <Typography.Text>Время решения: {duration(ticket.resolution_time_seconds)}</Typography.Text>
      <Typography.Text>Комментариев: {comments}</Typography.Text>
      <Table rowKey="event_id" size="small" dataSource={events} columns={[
        { title: "Событие", dataIndex: "event_type" },
        { title: "Поле", dataIndex: "field_name" },
        { title: "Время", dataIndex: "created_at", render: displayTime },
      ]} />
    </Space>
  )}</Result>;
}

function Agents({ from, to }: { from: string; to: string }) {
  const request = useAsync(() => apiRequest<Agent[]>("GET", "/analytics/agents", { params: { from, to } }), [from, to]);
  return <Result state={request}>{(rows) => <Table
    rowKey={(row) => `${row.date}-${row.support_agent_id}`} dataSource={rows}
    scroll={{ x: "max-content" }} columns={[
      { title: "Дата", dataIndex: "date" },
      { title: "Сотрудник", dataIndex: "display_name" },
      { title: "Назначено", dataIndex: "assigned_count" },
      { title: "Решено", dataIndex: "resolved_count" },
      { title: "В работе", dataIndex: "active_tickets", render: snapshot },
      { title: "Среднее время решения", dataIndex: "avg_resolution_time_seconds", render: duration },
    ]} />}</Result>;
}

function Registry({ from, to, dateBy, changeDateBy }: {
  from: string; to: string; dateBy: DateBy; changeDateBy: (value: DateBy) => void;
}) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState("newest");
  const [number, setNumber] = useState("");
  const [category, setCategory] = useState("");
  const [assignee, setAssignee] = useState("");
  const [status, setStatus] = useState<string>();
  const [priority, setPriority] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const size = 20;
  const request = useAsync(
    () => pageRequest<Ticket>("/analytics/tickets", { from, to, dateBy, number, category, assignee, status, priority, sort, page, size }),
    [from, to, dateBy, number, category, assignee, status, priority, sort, page],
  );
  function resetPage<T,>(set: (value: T) => void) {
    return (value: T) => { set(value); setPage(0); };
  }
  return <Space direction="vertical" size="middle" style={{ width: "100%" }}>
    <Space wrap>
      <Select aria-label="Дата отбора" value={dateBy} onChange={resetPage(changeDateBy)} options={[
        { value: "created", label: "По созданию" }, { value: "resolved", label: "По решениям" },
        { value: "closed", label: "По закрытию" },
      ]} />
      <Input.Search aria-label="Номер заявки" placeholder="Номер заявки" allowClear maxLength={30} onSearch={resetPage(setNumber)} />
      <Select aria-label="Статус" placeholder="Статус" allowClear style={{ minWidth: 140 }} options={options(stateOptions)} onChange={resetPage(setStatus)} />
      <Select aria-label="Приоритет" placeholder="Приоритет" allowClear style={{ minWidth: 140 }} options={options(priorityOptions)} onChange={resetPage(setPriority)} />
      <Input.Search aria-label="Категория" placeholder="Категория" allowClear maxLength={100} onSearch={resetPage(setCategory)} />
      <Input.Search aria-label="Исполнитель" placeholder="Исполнитель" allowClear maxLength={100} onSearch={resetPage(setAssignee)} />
      <Select aria-label="Сортировка" value={sort} onChange={resetPage(setSort)} options={[
        { value: "newest", label: "Сначала новые" }, { value: "oldest", label: "Сначала старые" },
      ]} />
    </Space>
    <Result state={request}>{(data) => <Table rowKey="ticket_id" dataSource={data.content} scroll={{ x: "max-content" }}
      pagination={{ current: data.page + 1, total: data.totalElements, pageSize: size, showSizeChanger: false, onChange: (p) => setPage(p - 1) }}
      columns={[
        { title: "Заявка", render: (_, ticket) => <Button type="link" onClick={() => setSelected(ticket.ticket_id)}>{ticket.ticket_number ?? ticket.ticket_id}</Button> },
        { title: "Статус", dataIndex: "status", render: (value: string) => labels[value] },
        { title: "Приоритет", dataIndex: "priority", render: (value: string) => labels[value] },
        { title: "Категория", dataIndex: "category" },
        { title: "Исполнитель", dataIndex: "assignee" },
        { title: "Создана", dataIndex: "created_at", render: displayTime },
        { title: "Решена", dataIndex: "resolved_at", render: displayTime },
        { title: "Закрыта", dataIndex: "closed_at", render: displayTime },
        { title: "Время решения", dataIndex: "resolution_time_seconds", render: duration },
      ]} />}</Result>
    <Drawer title="Детализация заявки" open={!!selected} onClose={() => setSelected(undefined)} width="min(680px, 100vw)">
      {selected && <TicketDetails key={selected} id={selected} />}
    </Drawer>
  </Space>;
}

function Workspace() {
  const today = new Date();
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 29);
  const [from, setFrom] = useState(start.toISOString().slice(0, 10));
  const [to, setTo] = useState(today.toISOString().slice(0, 10));
  const [tab, setTab] = useState("overview");
  const [dateBy, setDateBy] = useState<DateBy>("created");
  const valid = !!from && !!to && from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86_400_000;
  const overview = useAsync(
    () => valid ? apiRequest<Overview>("GET", "/analytics/overview", { params: { from, to } }) : Promise.resolve(undefined),
    [from, to, valid],
  );
  function openRegistry(by: DateBy) {
    setDateBy(by);
    setTab("tickets");
  }
  const metrics = [
    { field: "tickets_created", title: "Создано", by: "created" },
    { field: "tickets_resolved", title: "События решения", by: "resolved" },
    { field: "tickets_closed", title: "Закрыто", by: "closed" },
  ] as const;
  return <PageContainer width="wide">
    <Typography.Title level={2}>Аналитика</Typography.Title>
    <Space wrap>
      <label>С <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label>По <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      {valid && overview.data && <Typography.Text type="secondary">
        {overview.data.loadedThrough === null ? "Загрузка ещё не выполнялась" : `Данные обновлены ${displayTime(overview.data.loadedThrough)}`}
      </Typography.Text>}
    </Space>
    {!valid ? <Alert type="warning" message="Выберите корректный период до 366 дней" /> :
      <Tabs activeKey={tab} onChange={setTab} items={[
        { key: "overview", label: "Сводка", children: <Result state={overview}>{(data) => <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          <Space wrap>{metrics.map(({ field, title, by }) => <Card key={field}>
            <Statistic title={title} value={data.days.reduce((total, day) => total + day[field], 0)} />
            <Button type="link" onClick={() => openRegistry(by)}>Посмотреть заявки</Button>
          </Card>)}</Space>
          <Table rowKey="date" dataSource={data.days} scroll={{ x: "max-content" }} columns={[
            { title: "Дата", dataIndex: "date" },
            ...metrics.map(({ field, title }) => ({ title, dataIndex: field })),
            { title: "Открыто", dataIndex: "open_tickets", render: snapshot },
            { title: "Критичных", dataIndex: "critical_tickets", render: snapshot },
            { title: "Среднее время решения", dataIndex: "avg_resolution_time_seconds", render: duration },
          ]} />
        </Space>}</Result> },
        { key: "tickets", label: "Заявки", children: tab === "tickets" && <Registry key={`${from}:${to}`} from={from} to={to} dateBy={dateBy} changeDateBy={setDateBy} /> },
        { key: "agents", label: "Сотрудники", children: tab === "agents" && <Agents from={from} to={to} /> },
      ]} />}
  </PageContainer>;
}

export function AnalyticsPage() {
  return <Protected roles={["ANALYST"]}><Workspace /></Protected>;
}
