"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Typography } from "antd";
import { LoginForm, logout } from "@/features/auth";
import { homePath, useSession } from "@/entities/user";
import { ErrorState, LoadingState, PageContainer } from "@/shared/ui";

export function LoginPage() {
  const router = useRouter();
  const { user, loading, error, reload } = useSession();

  // Уже вошедшего пользователя на форму входа не пускаем
  useEffect(() => {
    if (user) router.replace(homePath(user.role));
  }, [user, router]);

  if (loading || user) return <PageContainer><LoadingState /></PageContainer>;
  if (error) return <PageContainer><ErrorState error={error} onRetry={reload} /><Button onClick={() => void logout()}>Вернуться к входу</Button></PageContainer>;

  return (
    <PageContainer>
      <Card>
        <Typography.Title level={3}>Вход</Typography.Title>
        <LoginForm />
      </Card>
    </PageContainer>
  );
}
