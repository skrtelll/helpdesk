"use client";

import { useState } from "react";
import { Alert, Button, Input, Modal, Select, Space, Table, Tag, Typography, type TableColumnsType } from "antd";
import { changeUserEnabled, changeUserRole, listAdminUsers, ROLE_LABEL, useSession, type User, type UserRole } from "@/entities/user";
import { Protected } from "@/features/auth";
import { errorText } from "@/shared/api";
import { useAsync } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState, PageContainer } from "@/shared/ui";

const PAGE_SIZE = 20;
const ROLES = (Object.keys(ROLE_LABEL) as UserRole[]).map((value) => ({ value, label: ROLE_LABEL[value] }));

type Action = { user: User; role: UserRole } | { user: User; enabled: boolean };

function UsersContent() {
  const session = useSession();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<UserRole | undefined>();
  const [enabled, setEnabled] = useState<boolean | undefined>();
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { data, error, loading, reload } = useAsync(
    () => listAdminUsers({ page, size: PAGE_SIZE, search, role, enabled }),
    [page, search, role, enabled],
  );

  function choose(action: Action) {
    setFailure(null);
    setSuccess(null);
    setAction(action);
  }

  async function confirm() {
    if (!action || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      if ("role" in action) await changeUserRole(action.user.id, action.role);
      else await changeUserEnabled(action.user.id, action.enabled);
      setSuccess("Данные пользователя обновлены");
      setAction(null);
      if (action.user.id === session.user?.id) session.reload();
      else if (page > 0) setPage(0);
      else reload();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const columns: TableColumnsType<User> = [
    { title: "Имя", dataIndex: "displayName", render: (name: string, user) => <>{name}{user.id === session.user?.id && <Tag style={{ marginInlineStart: 8 }}>Вы</Tag>}</> },
    { title: "Email", dataIndex: "email" },
    { title: "Роль", dataIndex: "role", render: (r: UserRole, user) => (
      <Select<UserRole> aria-label={`Роль: ${user.displayName}`} value={r} options={ROLES} style={{ width: 170 }}
        disabled={loading || busy} onChange={(next) => next !== r && choose({ user, role: next })} />
    ) },
    { title: "Статус", dataIndex: "enabled", render: (value: boolean) => <Tag color={value ? "green" : "default"}>{value ? "Активен" : "Отключён"}</Tag> },
    { title: "Действия", key: "actions", render: (_, user) => (
      <Button size="small" danger={user.enabled} disabled={loading || busy} onClick={() => choose({ user, enabled: !user.enabled })}>
        {user.enabled ? "Отключить" : "Включить"}
      </Button>
    ) },
  ];

  return (
    <PageContainer width="wide">
      <Typography.Title level={3}>Пользователи</Typography.Title>
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search allowClear aria-label="Поиск пользователей" placeholder="Имя или email" onSearch={(value) => { setSearch(value.trim()); setPage(0); }} style={{ width: 260 }} />
        <Select<UserRole> allowClear aria-label="Фильтр по роли" placeholder="Все роли" value={role} options={ROLES} onChange={(value) => { setRole(value); setPage(0); }} style={{ width: 180 }} />
        <Select<string> allowClear aria-label="Фильтр по статусу" placeholder="Все статусы" value={enabled === undefined ? undefined : String(enabled)}
          options={[{ value: "true", label: "Активные" }, { value: "false", label: "Отключённые" }]}
          onChange={(value) => { setEnabled(value === undefined ? undefined : value === "true"); setPage(0); }} style={{ width: 160 }} />
      </Space>
      {success && <Alert showIcon type="success" message={success} closable onClose={() => setSuccess(null)} style={{ marginBottom: 16 }} />}
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <LoadingState /> :
        !data || data.totalElements === 0 ? <EmptyState description="Пользователи не найдены" /> :
        <Table<User> rowKey="id" columns={columns} dataSource={data.content} loading={loading} scroll={{ x: true }}
          pagination={{ current: data.page + 1, total: data.totalElements, pageSize: PAGE_SIZE, showSizeChanger: false, onChange: (p) => setPage(p - 1) }} />}
      <Modal title="Подтвердите изменение" open={action !== null} onCancel={() => !busy && setAction(null)}
        onOk={confirm} confirmLoading={busy} cancelButtonProps={{ disabled: busy }} okText="Подтвердить" cancelText="Отмена">
        {action && <p>{action.user.displayName} ({action.user.email}): {"role" in action ? `изменить роль на «${ROLE_LABEL[action.role]}»?` : action.enabled ? "включить учётную запись?" : "отключить учётную запись и завершить её активные сессии?"}</p>}
        {failure && <Alert showIcon type="error" message={failure} />}
      </Modal>
    </PageContainer>
  );
}

export function AdminUsersPage() {
  return <Protected roles={["ADMIN"]}><UsersContent /></Protected>;
}
