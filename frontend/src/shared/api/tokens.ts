export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

/** Идентичность сессии не меняется при ротации токенов. Каждый вход создаёт новый объект. */
export interface Credentials {
  tokens: Tokens;
}

const KEY = "hd.tokens";
let initialized = false;
let current: Credentials | null = null;
const listeners = new Set<() => void>();

export function isTokens(value: unknown): value is Tokens {
  if (!value || typeof value !== "object") return false;
  const t = value as Partial<Tokens>;
  return typeof t.accessToken === "string" && t.accessToken.length > 0 &&
    typeof t.refreshToken === "string" && t.refreshToken.length > 0;
}

export function getSession(): Credentials | null {
  if (typeof window === "undefined") return null;
  if (!initialized) {
    initialized = true;
    // Старое постоянное хранилище больше не используется: требуется повторный вход.
    try { window.localStorage.removeItem(KEY); } catch { /* хранилище недоступно */ }
    try {
      const raw = window.sessionStorage.getItem(KEY);
      const tokens: unknown = raw ? JSON.parse(raw) : null;
      if (isTokens(tokens)) current = { tokens };
    } catch { /* хранилище недоступно или повреждено */ }
  }
  return current;
}

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    if (current) window.sessionStorage.setItem(KEY, JSON.stringify(current.tokens));
    else window.sessionStorage.removeItem(KEY);
  } catch { /* работаем в памяти, если браузер запрещает хранилище */ }
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Новый вход, а не ротация существующей сессии. */
export function saveTokens(tokens: Tokens): Credentials {
  getSession();
  if (!isTokens(tokens)) throw new Error("Сервер вернул некорректные токены");
  current = { tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken } };
  persist();
  notify();
  return current;
}

export function rotateTokens(session: Credentials, tokens: Tokens): boolean {
  if (getSession() !== session) return false;
  session.tokens = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  persist();
  return true;
}

/** Никогда не очищает новую сессию из обработчика старого запроса. */
export function clearTokens(expected: Credentials | null = getSession()): boolean {
  if (!expected || getSession() !== expected) return false;
  current = null;
  persist();
  notify();
  return true;
}
