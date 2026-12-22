"use client";

import { useParams } from "next/navigation";
import { Protected } from "@/features/auth";
import { TicketWorkspace } from "@/features/ticket-workspace";
import { isStaff, useSession } from "@/entities/user";
import { LoadingState, PageContainer } from "@/shared/ui";

function TicketDetailContent({ id }: { id: string }) {
  const { user } = useSession();
  return <TicketWorkspace key={id} id={id} support={!!user && isStaff(user.role)} />;
}

export function TicketDetailPage() {
  const id = useParams<{ id: string }>()?.id;
  return <Protected>{id ? <TicketDetailContent id={id} /> : <PageContainer><LoadingState /></PageContainer>}</Protected>;
}

export function TicketDetailPage() {
  const id = useParams<{ id: string }>()?.id;
  return (
    <Protected>
      {id ? <TicketDetailContent id={id} /> : <PageContainer><LoadingState /></PageContainer>}
    </Protected>
  );
}
