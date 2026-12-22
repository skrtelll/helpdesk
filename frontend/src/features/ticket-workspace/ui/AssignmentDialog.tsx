"use client";

import { useState } from "react";
import { Button, Input, Modal, Popconfirm, Select, Space, Table, type TableColumnsType } from "antd";
import { listAdminUsers, ROLE_LABEL, type User, type UserRole } from "@/entities/user";
import { assignTicket, type Ticket } from "@/entities/ticket";
import { useAsync } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui";
import type { RunTicketMutation } from "../model/mutation";

const PAGE_SIZE = 10;
type StaffRole = Extract<UserRole, "SUPPORT" | "ADMIN">;

function StaffPicker({ ticket, disabled, onAssign }: { ticket: Ticket; disabled: boolean; onAssign: (user: User) => Promise<void> }) {
  const [role, setRole] = useState<StaffRole>("SUPPORT");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const { data, error, loading, reload } = useAsync(
    () => listAdminUsers({ role, enabled: true, search, page, size: PAGE_SIZE }),
    [role, search, page],
  );

  const columns: TableColumnsType<User> = [
    { title: "Имя", dataIndex: "displayName" },
    { title: "Email", dataIndex: "email" },
    { title: "Действие", key: "assign", render: (_, user) => {
      const current = user.id === ticket.assignee?.id;
      if (current) return "Текущий";
      return (
        <Popconfirm title={ticket.assignee ? "Переназначить исполнителя?" : "Назначить исполнителя?"}
          description={user.displayName} okText="Подтвердить" cancelText="Отмена" onConfirm={() => onAssign(user)}
          disabled={disabled || loading || !user.enabled || (user.role !== "SUPPORT" && user.role !== "ADMIN")}>
          <Button size="small" type="primary" disabled={disabled || loading || !user.enabled || (user.role !== "SUPPORT" && user.role !== "ADMIN")}>Выбрать</Button>
        </Popconfirm>
      );
    } },
  ];

  return <>
    <Space wrap style={{ marginBottom: 16 }}>
      <Select<StaffRole> aria-label="Роль исполнителя" value={role} style={{ width: 180 }} disabled={disabled}
        options={[{ value: "SUPPORT", label: ROLE_LABEL.SUPPORT }, { value: "ADMIN", label: ROLE_LABEL.ADMIN }]}
        onChange={(v) => { setRole(v); setPage(0); }} />
      <Input.Search allowClear aria-label="Поиск исполнителя" placeholder="Имя или email" disabled={disabled} onSearch={(v) => { setSearch(v.trim()); setPage(0); }} style={{ maxWidth: 260 }} />
    </Space>
    {loading && !data ? <LoadingState /> : error ? <ErrorState error={error} onRetry={reload} /> :
      !data || data.totalElements === 0 ? <EmptyState description="Активные сотрудники не найдены" /> :
      <Table<User> dataSource={data.content} rowKey="id" columns={columns} loading={loading} scroll={{ x: true }}
        pagination={{ current: data.page + 1, total: data.totalElements, pageSize: PAGE_SIZE, showSizeChanger: false, onChange: (p) => setPage(p - 1) }} />}
  </>;
}

export function AssignmentDialog({ ticket, disabled, run }: { ticket: Ticket; disabled: boolean; run: RunTicketMutation }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button disabled={disabled} onClick={() => setOpen(true)}>{ticket.assignee ? "Переназначить исполнителя" : "Назначить исполнителя"}</Button>
    <Modal title={ticket.assignee ? "Переназначение исполнителя" : "Назначение исполнителя"} open={open} footer={null}
      onCancel={() => { if (!disabled) setOpen(false); }} closable={!disabled} maskClosable={!disabled} width={760}>
      {open && <StaffPicker ticket={ticket} disabled={disabled} onAssign={async (user) => {
        await run(() => assignTicket(ticket.id, user.id, ticket.version), "Исполнитель назначен");
        // Ошибку (включая 409) показывает основная карточка после обновления данных.
        setOpen(false);
      }} />}
    </Modal>
  </>;
}
