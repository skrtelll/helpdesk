"use client";

import Link from "next/link";
import { Table, type TableColumnsType } from "antd";
import type { Page } from "@/shared/api";
import { formatDate, type TicketSummary } from "../model/types";
import { TicketPriorityTag, TicketStatusTag } from "./TicketTags";

interface Props {
  data: Page<TicketSummary>;
  loading: boolean;
  onPageChange: (page: number) => void;
  ticketHref: (id: string) => string;
}

export function TicketTable({ data, loading, onPageChange, ticketHref }: Props) {
  const columns: TableColumnsType<TicketSummary> = [
    { title: "№", dataIndex: "number", render: (number: string, t) => <Link href={ticketHref(t.id)}>{number}</Link> },
    { title: "Тема", dataIndex: "title" },
    { title: "Статус", dataIndex: "status", render: (s: TicketSummary["status"]) => <TicketStatusTag status={s} /> },
    { title: "Категория", dataIndex: "category", render: (c: TicketSummary["category"]) => c.name },
    { title: "Приоритет", dataIndex: "priority", render: (p: TicketSummary["priority"]) => <TicketPriorityTag priority={p} /> },
    { title: "Исполнитель", dataIndex: "assignee", render: (a: TicketSummary["assignee"]) => a?.displayName ?? "—" },
    { title: "Создана", dataIndex: "createdAt", render: (d: string) => formatDate(d) },
    { title: "Обновлена", dataIndex: "updatedAt", render: (d: string) => formatDate(d) },
  ];
  return <Table<TicketSummary> rowKey="id" columns={columns} dataSource={data.content} loading={loading} scroll={{ x: true }}
    pagination={{ current: data.page + 1, pageSize: data.size, total: data.totalElements, showSizeChanger: false, hideOnSinglePage: true, onChange: (p) => onPageChange(p - 1) }} />;
}
