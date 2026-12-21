"use client";

import { useState } from "react";
import { Alert, Button, Form, Input, Modal, Space, Table, Tag, Typography, type TableColumnsType } from "antd";
import { changeCategoryActive, createCategory, listAdminCategories, updateCategory, type AdminCategory } from "@/entities/category";
import { Protected } from "@/features/auth";
import { errorText } from "@/shared/api";
import { applyFieldErrors, useAsync } from "@/shared/lib";
import { EmptyState, ErrorState, LoadingState, PageContainer } from "@/shared/ui";

interface Values { code: string; name: string; description?: string }
type Action = { type: "create" } | { type: "edit" | "toggle"; category: AdminCategory };

function CategoriesContent() {
  const { data, error, loading, reload } = useAsync(listAdminCategories, []);
  const [form] = Form.useForm<Values>();
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function choose(next: Action) {
    setFailure(null);
    setSuccess(null);
    form.resetFields();
    if (next.type === "edit") form.setFieldsValue({ code: next.category.code, name: next.category.name, description: next.category.description ?? "" });
    setAction(next);
  }

  async function save(values?: Values) {
    if (!action || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      if (action.type === "toggle") await changeCategoryActive(action.category.id, !action.category.active);
      else if (values) {
        const input = { name: values.name.trim(), description: values.description?.trim() ?? "" };
        if (action.type === "create") await createCategory({ ...input, code: values.code.trim() });
        else await updateCategory(action.category.id, input);
      }
      setAction(null);
      setSuccess("Категория сохранена");
      reload();
    } catch (e) {
      setFailure(errorText(e));
      applyFieldErrors(form, e);
    } finally {
      setBusy(false);
    }
  }

  const columns: TableColumnsType<AdminCategory> = [
    { title: "Код", dataIndex: "code" },
    { title: "Название", dataIndex: "name" },
    { title: "Описание", dataIndex: "description", render: (value: string | null) => value || "—" },
    { title: "Статус", dataIndex: "active", render: (active: boolean) => <Tag color={active ? "green" : "default"}>{active ? "Активна" : "Неактивна"}</Tag> },
    { title: "Действия", key: "actions", render: (_, category) => (
      <Space wrap>
        <Button size="small" disabled={busy || loading} onClick={() => choose({ type: "edit", category })}>Изменить</Button>
        <Button size="small" disabled={busy || loading} danger={category.active} onClick={() => choose({ type: "toggle", category })}>{category.active ? "Деактивировать" : "Активировать"}</Button>
      </Space>
    ) },
  ];

  return (
    <PageContainer width="wide">
      <Space wrap style={{ marginBottom: 16, width: "100%", justifyContent: "space-between" }}>
        <Typography.Title level={3} style={{ margin: 0 }}>Категории</Typography.Title>
        <Button type="primary" disabled={loading || !!error} onClick={() => choose({ type: "create" })}>Создать категорию</Button>
      </Space>
      {success && <Alert type="success" showIcon message={success} closable onClose={() => setSuccess(null)} style={{ marginBottom: 16 }} />}
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <LoadingState /> :
        !data?.length ? <EmptyState description="Категорий пока нет" /> :
        <Table<AdminCategory> rowKey="id" columns={columns} dataSource={data} loading={loading} scroll={{ x: true }} pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }} />}
      <Modal title={action?.type === "create" ? "Создание категории" : action?.type === "edit" ? "Редактирование категории" : "Изменение статуса"}
        open={action !== null} onCancel={() => !busy && setAction(null)} onOk={() => action?.type === "toggle" ? void save() : form.submit()}
        confirmLoading={busy} cancelButtonProps={{ disabled: busy }} okText={action?.type === "toggle" ? "Подтвердить" : "Сохранить"} cancelText="Отмена" forceRender>
        {failure && <Alert showIcon type="error" message={failure} style={{ marginBottom: 16 }} />}
        {action?.type === "toggle" && (
          <p>{action.category.active ? `Деактивировать категорию «${action.category.name}»? Существующие заявки сохранят категорию.` : `Активировать категорию «${action.category.name}»?`}</p>
        )}
          <Form<Values> form={form} layout="vertical" disabled={busy} onFinish={save} style={{ display: action?.type === "toggle" ? "none" : undefined }}>
            <Form.Item name="code" label="Код" rules={[{ required: true, message: "Введите код" }, { max: 50, message: "Не более 50 символов" }, { pattern: /^[A-Z][A-Z0-9_]*$/, message: "Латиница в верхнем регистре, цифры и _; начало — буква" }]}>
              <Input disabled={action?.type === "edit"} maxLength={50} placeholder="HARDWARE" />
            </Form.Item>
            <Form.Item name="name" label="Название" rules={[{ required: true, whitespace: true, message: "Введите название" }, { max: 100, message: "Не более 100 символов" }]}>
              <Input maxLength={100} />
            </Form.Item>
            <Form.Item name="description" label="Описание"><Input.TextArea rows={3} /></Form.Item>
          </Form>
      </Modal>
    </PageContainer>
  );
}

export function AdminCategoriesPage() {
  return <Protected roles={["ADMIN"]}><CategoriesContent /></Protected>;
}
