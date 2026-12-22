"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ROUTES } from "@/shared/config";
import { Button, Empty, Result, Spin } from "antd";
import { ApiError, errorText } from "@/shared/api";

export function LoadingState() {
  return (
    <div role="status" style={{ textAlign: "center", padding: 48 }}>
      <Spin size="large" />
      <p style={{ marginTop: 12, color: "#667085" }}>Загрузка…</p>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  // 403 — экран отказа в доступе (документация, п. 9.1), повторять бессмысленно
  if (error instanceof ApiError && error.status === 403) return <ForbiddenState description={error.message} />;
  if (error instanceof ApiError && error.status === 401 && error.code !== "SESSION_CHANGED") return <Result status="warning" title="Требуется вход" subTitle="Сессия истекла. Войдите снова." extra={<Link href={ROUTES.login}><Button type="primary">Войти</Button></Link>} />;
  return (
    <Result
      status="error"
      title="Не удалось загрузить данные"
      subTitle={errorText(error)}
      extra={onRetry ? <Button type="primary" onClick={onRetry}>Повторить</Button> : undefined}
    />
  );
}

export function EmptyState({ description, action }: { description: string; action?: ReactNode }) {
  return <Empty description={description} style={{ padding: 32 }}>{action}</Empty>;
}

export function ForbiddenState({ description = "Этот раздел недоступен для вашей роли" }: { description?: string }) {
  return <Result status="403" title="Нет доступа" subTitle={description} extra={<Link href={ROUTES.tickets}><Button type="primary">К заявкам</Button></Link>} />;
}
