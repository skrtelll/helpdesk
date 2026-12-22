"use client";

import { useState } from "react";
import { Alert, Button, Card, Popconfirm, Select, Space, Typography } from "antd";
import { listCategories } from "@/entities/category";
import { cancelTicket, closeTicket, changeTicketCategory, changeTicketPriority, changeTicketStatus, takeTicketVersion,
  PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, type Ticket, type TicketPriority, type TicketStatus } from "@/entities/ticket";
import { useAsync } from "@/shared/lib";
import type { TicketPermissions } from "../model/permissions";
import type { RunTicketMutation } from "../model/mutation";
import { AssignmentDialog } from "./AssignmentDialog";

interface Props {
  ticket: Ticket;
  permissions: TicketPermissions;
  disabled: boolean;
  run: RunTicketMutation;
}

function CategoryEditor({ ticket, disabled, run }: Pick<Props, "ticket" | "disabled" | "run">) {
  const categories = useAsync(listCategories, []);
  const [category, setCategory] = useState(ticket.category.code);
  const options = (categories.data ?? []).map((c) => ({ value: c.code, label: c.name }));
  if (!options.some((c) => c.value === ticket.category.code)) {
    options.unshift({ value: ticket.category.code, label: ticket.category.name });
  }
  return <Space direction="vertical" style={{ width: "100%" }}>
    <Typography.Text strong>Категория</Typography.Text>
    {categories.error ? <Alert type="warning" showIcon message="Не удалось загрузить категории" action={<Button size="small" onClick={categories.reload}>Повторить</Button>} /> : null}
    <Space wrap>
      <Select<string> aria-label="Новая категория" value={category} options={options} showSearch optionFilterProp="label" onChange={setCategory}
        loading={categories.loading} disabled={disabled || categories.loading || !!categories.error} style={{ width: 220 }} />
      <Button disabled={disabled || categories.loading || !!categories.error || category === ticket.category.code}
        onClick={() => void run(() => changeTicketCategory(ticket.id, category, ticket.version), "Категория изменена")}>Сохранить</Button>
    </Space>
  </Space>;
}

export function TicketActions({ ticket, permissions, disabled, run }: Props) {
  const [targetStatus, setTargetStatus] = useState<TicketStatus>();
  const [priority, setPriority] = useState(ticket.priority);
  const hasActions = permissions.canEdit || permissions.canCancel || permissions.canClose;
  if (!hasActions) return null;

  return (
    <Card title="Действия по заявке">
      <Space direction="vertical" size="large" style={{ display: "flex" }}>
        {(permissions.canTake || permissions.canAssign || permissions.canCancel || permissions.canClose) && (
          <Space wrap>
            {permissions.canTake && <Button type="primary" disabled={disabled} onClick={() => void run(() => takeTicketVersion(ticket.id, ticket.version), "Заявка взята в работу")}>Взять в работу</Button>}
            {permissions.canAssign && <AssignmentDialog ticket={ticket} disabled={disabled} run={run} />}
            {permissions.canCancel && (
              <Popconfirm title="Отменить заявку?" description="После отмены заявка станет недоступна для изменений." okText="Отменить заявку" cancelText="Назад"
                disabled={disabled} onConfirm={async () => { await run(() => cancelTicket(ticket.id, ticket.version), "Заявка отменена"); }}>
                <Button danger disabled={disabled}>Отменить заявку</Button>
              </Popconfirm>
            )}
            {permissions.canClose && (
              <Popconfirm title="Закрыть решённую заявку?" description="Закрытая заявка больше не редактируется." okText="Закрыть" cancelText="Назад"
                disabled={disabled} onConfirm={async () => { await run(() => closeTicket(ticket.id, ticket.version), "Заявка закрыта"); }}>
                <Button type="primary" disabled={disabled}>Закрыть заявку</Button>
              </Popconfirm>
            )}
          </Space>
        )}
        {permissions.canEdit && <>
          {permissions.statusOptions.length > 0 && (
            <Space direction="vertical">
              <Typography.Text strong>Статус</Typography.Text>
              <Space wrap>
                <Select<TicketStatus> aria-label="Следующий статус" placeholder="Выберите статус" value={targetStatus} onChange={setTargetStatus}
                  options={permissions.statusOptions.map((value) => ({ value, label: STATUS_LABEL[value] }))} style={{ width: 220 }} disabled={disabled} />
                <Button type="primary" disabled={disabled || !targetStatus || !permissions.statusOptions.includes(targetStatus)}
                  onClick={() => { if (targetStatus) void run(() => changeTicketStatus(ticket.id, targetStatus, ticket.version), "Статус изменён"); }}>Сохранить</Button>
              </Space>
            </Space>
          )}
          <Space direction="vertical">
            <Typography.Text strong>Приоритет</Typography.Text>
            <Space wrap>
              <Select<TicketPriority> aria-label="Новый приоритет" value={priority} onChange={setPriority} disabled={disabled}
                options={PRIORITIES.map((value) => ({ value, label: PRIORITY_LABEL[value] }))} style={{ width: 220 }} />
              <Button disabled={disabled || priority === ticket.priority} onClick={() => void run(() => changeTicketPriority(ticket.id, priority, ticket.version), "Приоритет изменён")}>Сохранить</Button>
            </Space>
          </Space>
          <CategoryEditor ticket={ticket} disabled={disabled} run={run} />
        </>}
      </Space>
    </Card>
  );
}
