"use client";

import { useState } from "react";
import { Alert, Button, Card, Divider, Form, Input, Pagination, Radio, Space, Tag, Typography } from "antd";
import { addTicketComment, formatDate, type TicketComment, type Ticket } from "@/entities/ticket";
import { ROLE_LABEL } from "@/entities/user";
import type { Page } from "@/shared/api";
import { EmptyState, ErrorState, LoadingState } from "@/shared/ui";
import type { AsyncState } from "@/shared/lib";
import type { TicketPermissions } from "../model/permissions";
import type { RunTicketMutation } from "../model/mutation";

export const COMMENTS_PAGE_SIZE = 20;
interface Props {
  ticket: Ticket;
  permissions: TicketPermissions;
  disabled: boolean;
  comments: AsyncState<Page<TicketComment>>;
  page: number;
  setPage: (page: number) => void;
  run: RunTicketMutation;
}

export function TicketComments({ ticket, permissions, disabled, comments, page, setPage, run }: Props) {
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  // USER backend не возвращает внутренние комментарии; не отображаем их и при ошибочном ответе.
  const visible = (comments.data?.content ?? []).filter((c) => permissions.staff || !c.internal);

  async function submit() {
    const value = text.trim();
    if (disabled || !permissions.canComment || !value || value.length > 5000) return;
    if (await run(() => addTicketComment(ticket.id, value, permissions.staff && internal), "Комментарий добавлен")) {
      setText("");
      setInternal(false);
      // Комментарии упорядочены по createdAt ASC; новый обычно на последней странице.
      if (comments.data) setPage(Math.floor(comments.data.totalElements / COMMENTS_PAGE_SIZE));
    }
  }

  return (
    <Card title="Комментарии" extra={<Button size="small" onClick={comments.reload} disabled={disabled} loading={comments.loading}>Обновить</Button>}>
      {comments.loading && !comments.data ? <LoadingState /> : comments.error ? <ErrorState error={comments.error} onRetry={comments.reload} /> :
        visible.length === 0 ? <EmptyState description="Комментариев пока нет" /> :
        <Space direction="vertical" size={12} style={{ display: "flex" }}>
          {visible.map((c) => (
            <div key={c.id} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: 12, background: c.internal ? "#fffbe6" : "#fafafa" }}>
              <Space wrap>
                <Typography.Text strong>{c.author.displayName}</Typography.Text>
                <Typography.Text type="secondary">{ROLE_LABEL[c.author.role]} · {formatDate(c.createdAt)}</Typography.Text>
                {permissions.staff && <Tag color={c.internal ? "gold" : "blue"}>{c.internal ? "Внутренний" : "Публичный"}</Tag>}
              </Space>
              <Typography.Paragraph style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "8px 0 0" }}>{c.text}</Typography.Paragraph>
            </div>
          ))}
        </Space>}
      {comments.data && comments.data.totalElements > COMMENTS_PAGE_SIZE && (
        <Pagination current={page + 1} total={comments.data.totalElements} pageSize={COMMENTS_PAGE_SIZE} showSizeChanger={false}
          disabled={disabled || comments.loading} onChange={(p) => setPage(p - 1)} style={{ marginTop: 16 }} />
      )}
      <Divider />
      {permissions.canComment ? (
        <Form layout="vertical" onFinish={submit}>
          {permissions.staff && (
            <Form.Item label="Видимость комментария">
              <Radio.Group value={internal ? "internal" : "public"} onChange={(e) => setInternal(e.target.value === "internal")} disabled={disabled}>
                <Radio.Button value="public">Публичный</Radio.Button>
                <Radio.Button value="internal">Внутренний</Radio.Button>
              </Radio.Group>
              {internal && <Alert showIcon type="warning" message="Внутренний комментарий виден только сотрудникам поддержки и администраторам." style={{ marginTop: 8 }} />}
            </Form.Item>
          )}
          <Form.Item label="Новый комментарий" required>
            <Input.TextArea aria-label="Текст комментария" rows={4} maxLength={5000} showCount value={text}
              onChange={(e) => setText(e.target.value)} disabled={disabled} placeholder="Введите комментарий…" />
          </Form.Item>
          {!permissions.staff && ticket.status === "WAITING_FOR_USER" && <Typography.Paragraph type="secondary">После публичного ответа заявка вернётся в работу.</Typography.Paragraph>}
          <Button type="primary" htmlType="submit" disabled={disabled || !text.trim()}>{permissions.staff && internal ? "Добавить внутренний" : "Отправить комментарий"}</Button>
        </Form>
      ) : <Typography.Text type="secondary">Добавление комментариев недоступно для этой заявки.</Typography.Text>}
    </Card>
  );
}
