"use client";

import { useParams } from "next/navigation";
import { Protected } from "@/features/auth";
import { TicketWorkspace } from "@/features/ticket-workspace";
import { LoadingState, PageContainer } from "@/shared/ui";

export function SupportTicketDetailPage() {
  const id = useParams<{ id: string }>()?.id;
  return <Protected roles={["SUPPORT", "ADMIN"]}>{id ? <TicketWorkspace key={id} id={id} support /> : <PageContainer><LoadingState /></PageContainer>}</Protected>;
}
