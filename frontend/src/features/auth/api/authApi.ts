import { apiRequest, logoutSession, type Tokens } from "@/shared/api";

export function login(email: string, password: string): Promise<Tokens> {
  return apiRequest<Tokens>("POST", "/auth/login", { auth: false, body: { email, password } });
}

export function register(email: string, password: string, displayName: string): Promise<unknown> {
  return apiRequest<unknown>("POST", "/auth/register", { auth: false, body: { email, password, displayName } });
}

/** Возвращает подтверждение серверного отзыва; локальная сессия закрывается сразу. */
export const logout = logoutSession;
