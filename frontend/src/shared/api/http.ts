import { isPage, type Page } from "./types";
import { clearTokens, getSession, isTokens, rotateTokens, type Credentials, type Tokens } from "./tokens";

// Запросы на backend маршрутизирует nginx на уровне инфраструктуры; frontend от адреса backend не зависит.
const BASE = "/api/v1";

export class ApiError extends Error {
  status: number; // 0 — нет связи с сервером
  code: string;
  fieldErrors?: Record<string, string>;

  constructor(status: number, code: string, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

type Params = Record<string, string | number | boolean | undefined | null>;
interface Options {
  params?: Params;
  body?: unknown;
  /** false — для login/register/refresh: без Authorization и без попытки refresh */
  auth?: boolean;
}

function defaultMessage(status: number): string {
  if (status === 401) return "Требуется вход";
  if (status === 403) return "Недостаточно прав для этого действия";
  if (status === 404) return "Не найдено";
  if (status === 409) return "Конфликт данных, обновите страницу и повторите";
  if (status === 422) return "Проверьте введённые данные";
  if (status >= 500) return "Ошибка сервера, попробуйте позже";
  return "Не удалось выполнить запрос";
}

/** Backend отдаёт fieldErrors массивом [{field, message}]. */
function normalizeFieldErrors(raw: unknown): Record<string, string> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const item of raw as { field?: string; message?: string }[]) {
    if (item.field) out[item.field] = item.message ?? "Некорректное значение";
  }
  return out;
}

function buildUrl(path: string, params?: Params): string {
  const sp = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return `${BASE}${path}${qs ? `?${qs}` : ""}`;
}

async function rawFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Нет связи с сервером. Проверьте, что backend запущен");
  }
}

type RefreshResult =
  | { kind: "ok"; tokens: Tokens }
  | { kind: "rejected" | "unavailable" };

const REFRESH_REJECTED_STATUSES = new Set([400, 401, 403, 422]);
// Один refresh на сессию. Разные входы никогда не делят один запрос.
const refreshing = new Map<Credentials, Promise<RefreshResult>>();

async function exchange(tokens: Tokens): Promise<RefreshResult> {
  try {
    const res = await rawFetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken: tokens.refreshToken }),
    });
    if (!res.ok) return { kind: REFRESH_REJECTED_STATUSES.has(res.status) ? "rejected" : "unavailable" };
    const next: unknown = await res.json();
    return isTokens(next) ? { kind: "ok", tokens: next } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}

function refresh(session: Credentials): Promise<RefreshResult> {
  const pending = refreshing.get(session);
  if (pending) return pending;
  const operation = exchange(session.tokens).then((result) => {
    // Даже после logout возвращаем новую пару инициатору выхода для её отзыва,
    // но никогда не восстанавливаем завершённую сессию.
    if (result.kind === "ok") rotateTokens(session, result.tokens);
    return result;
  }).finally(() => { refreshing.delete(session); });
  refreshing.set(session, operation);
  return operation;
}

function sessionChanged(): ApiError {
  return new ApiError(401, "SESSION_CHANGED", "Сессия изменилась. Повторите действие");
}

function requireCurrent(session: Credentials): void {
  if (getSession() !== session) throw sessionChanged();
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let data: { code?: string; message?: string; fieldErrors?: unknown } = {};
    try {
      const body = await res.json();
      if (body && typeof body === "object") data = body;
    } catch { /* тело ответа не JSON */ }
    throw new ApiError(res.status, data.code ?? "UNKNOWN", data.message ?? defaultMessage(res.status), normalizeFieldErrors(data.fieldErrors));
  }
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(0, "INVALID_RESPONSE", "Сервер вернул некорректный ответ");
  }
}

async function send<T>(method: string, path: string, opts: Options, session: Credentials | null, canRetry: boolean): Promise<T> {
  if (session) requireCurrent(session);
  const tokens = session?.tokens;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";

  try {
    const res = await rawFetch(buildUrl(path, opts.params), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

    if (session) requireCurrent(session);
    if (res.status === 401 && session && tokens) {
      if (canRetry) {
        // Запоздалый 401: другая операция уже обновила токены этой же сессии.
        if (session.tokens !== tokens) return await send<T>(method, path, opts, session, false);
        const result = await refresh(session);
        requireCurrent(session);
        if (result.kind === "ok") return await send<T>(method, path, opts, session, false);
        if (result.kind === "unavailable") {
          throw new ApiError(0, "SESSION_REFRESH_FAILED", "Не удалось обновить сессию. Проверьте связь и повторите действие");
        }
      }
      // Окончательный 401 относится только к использованной паре.
      if (session.tokens === tokens) {
        clearTokens(session);
        throw new ApiError(401, "SESSION_EXPIRED", "Сессия закончилась. Войдите снова");
      }
      throw sessionChanged();
    }

    const result = await parseResponse<T>(res);
    if (session) requireCurrent(session);
    return result;
  } catch (error) {
    // Даже поздний успешный ответ или ошибка чтения тела не принадлежат новому входу.
    if (session && getSession() !== session &&
        !(error instanceof ApiError && error.code === "SESSION_EXPIRED")) throw sessionChanged();
    throw error;
  }
}

export function apiRequest<T>(method: "GET" | "POST" | "PATCH", path: string, opts: Options = {}): Promise<T> {
  const session = opts.auth === false ? null : getSession();
  if (opts.auth !== false && !session) return Promise.reject(new ApiError(401, "SESSION_EXPIRED", "Требуется вход"));
  return send<T>(method, path, opts, session, true);
}

/** Единый контракт постраничных API. */
export async function pageRequest<T>(path: string, params: Params = {}): Promise<Page<T>> {
  const page = await apiRequest<unknown>("GET", path, { params });
  if (!isPage<T>(page)) throw new ApiError(0, "INVALID_RESPONSE", "Сервер вернул некорректный формат списка");
  return page;
}

async function revoke(tokens: Tokens): Promise<Response> {
  return rawFetch(`${BASE}/auth/logout`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${tokens.accessToken}` },
    body: JSON.stringify({ refreshToken: tokens.refreshToken }),
  });
}

/**
 * Локальный выход немедленный; сетевой отзыв только для завершённой сессии.
 * Если refresh уже начался, дожидаемся его и отзываем ротированный токен.
 * При 401 от logout обновляем именно старую пару без сохранения и повторяем logout.
 * false — не удалось подтвердить отзыв на сервере.
 */
export async function logoutSession(): Promise<boolean> {
  const session = getSession();
  if (!session) return true;
  const pending = refreshing.get(session);
  let tokens = session.tokens;
  let uncertainRotation = false;
  clearTokens(session);
  try {
    if (pending) {
      const result = await pending;
      if (result.kind === "ok") tokens = result.tokens;
      else if (result.kind === "rejected") return true; // refresh уже недействителен
      else uncertainRotation = true; // сервер мог ротировать токен, не доставив ответ
    }
    const result = await revoke(tokens);
    if (result.ok) return !uncertainRotation;
    if (result.status !== 401) return false;
    const renewed = await exchange(tokens);
    if (renewed.kind === "rejected") return !uncertainRotation;
    if (renewed.kind !== "ok") return false;
    return (await revoke(renewed.tokens)).ok;
  } catch {
    return false;
  }
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Неизвестная ошибка";
}