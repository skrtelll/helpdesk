"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button, Menu, message, Space } from "antd";
import { ROLE_LABEL, useSession, type UserRole } from "@/entities/user";
import { getSession } from "@/shared/api";
import { ROUTES } from "@/shared/config";
import { ErrorState, ForbiddenState, LoadingState, PageContainer } from "@/shared/ui";
import { logout } from "../api/authApi";

interface NavItem {
  href: string;
  label: string;
  roles?: UserRole[];
}

const NAV: NavItem[] = [
  { href: ROUTES.queue, label: "Очередь", roles: ["SUPPORT", "ADMIN"] },
  { href: ROUTES.myTickets, label: "Мои в работе", roles: ["SUPPORT", "ADMIN"] },
  { href: ROUTES.tickets, label: "Заявки" },
  { href: ROUTES.ticketNew, label: "Новая заявка" },
  { href: ROUTES.adminUsers, label: "Пользователи", roles: ["ADMIN"] },
  { href: ROUTES.adminCategories, label: "Категории", roles: ["ADMIN"] },
];

export function Protected({ roles, children }: { roles?: UserRole[]; children: ReactNode }) {
  const { user, loading, error, reload } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !error && !user) router.replace(ROUTES.login);
  }, [loading, error, user, router]);

  // logout закрывает локальную сессию синхронно; старый ответ не перенаправляет новый вход.
  function onLogout() {
    void logout().then((revoked) => {
      if (!revoked && !getSession()) message.warning("Вы вышли локально, но серверный отзыв сессии не подтверждён.");
    });
  }

  if (loading) return <PageContainer><LoadingState /></PageContainer>;
  if (error) return <PageContainer><ErrorState error={error} onRetry={reload} /><Button onClick={onLogout}>Выйти</Button></PageContainer>;
  if (!user) return null;

  const items = NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => ({
    key: n.href,
    label: <Link href={n.href}>{n.label}</Link>,
  }));
  const selected = pathname === ROUTES.ticketNew ? ROUTES.ticketNew :
    pathname?.startsWith("/support/tickets/") ? ROUTES.myTickets :
    pathname?.startsWith(ROUTES.tickets + "/") ? ROUTES.tickets : pathname;

  return (
    <>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "8px 16px", background: "#fff", borderBottom: "1px solid #e5e7eb" }}>
        <strong>HelpDesk</strong>
        <Menu mode="horizontal" selectedKeys={selected ? [selected] : []} items={items} style={{ flex: "1 1 240px", minWidth: 0, borderBottom: "none" }} />
        <Space wrap>
          <span>{user.displayName} <span style={{ color: "#667085" }}>· {ROLE_LABEL[user.role]}</span></span>
          <Button size="small" onClick={onLogout}>Выйти</Button>
        </Space>
      </header>
      {roles && !roles.includes(user.role) ? <PageContainer><ForbiddenState /></PageContainer> : children}
    </>
  );
}
