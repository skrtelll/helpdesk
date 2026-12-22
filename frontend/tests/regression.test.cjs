// Node test runner; используем уже установленный TypeScript, без новых зависимостей.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request.startsWith("@/") ? path.join(root, "src", request.slice(2)) : request, ...rest);
};
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};

function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
}
global.window = { localStorage: storage(), sessionStorage: storage() };
window.localStorage.setItem("hd.tokens", JSON.stringify({ accessToken: "legacy", refreshToken: "legacy" }));
const { apiRequest, logoutSession, getSession, saveTokens, clearTokens } = require("../src/shared/api");
const { loadSessionProfile } = require("../src/entities/user/model/profile");
const { getMe } = require("../src/entities/user/api/userApi");
const { listTickets, listQueue, getTicket } = require("../src/entities/ticket/api/ticketApi");
const { login } = require("../src/features/auth/api/authApi");
const { listAdminUsers, changeUserRole, changeUserEnabled } = require("../src/entities/user/api/adminUserApi");
const { listAdminCategories, createCategory, updateCategory, changeCategoryActive } = require("../src/entities/category/api/adminCategoryApi");

const A = { accessToken: "a1", refreshToken: "r1" };
const ROTATED = { accessToken: "a2", refreshToken: "r2" };
const B = { accessToken: "b1", refreshToken: "s1" };
const user = { id: "1", email: "test@example.com", role: "ADMIN", displayName: "Test", enabled: true };
const unauthorized = () => Response.json({ code: "UNAUTHORIZED" }, { status: 401 });
const response = (data) => Response.json(data);
const noContent = () => new Response(null, { status: 204 });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const until = async (condition) => {
  for (let n = 0; n < 100; n++) { if (condition()) return; await new Promise((r) => setTimeout(r, 1)); }
  assert.fail("Ожидаемый запрос не начался");
};
const body = (init) => JSON.parse(init.body);
const authorization = (init) => init.headers.Authorization;

beforeEach(() => {
  clearTokens();
  saveTokens(A);
  global.fetch = () => { throw new Error("Неожиданный сетевой запрос"); };
});

test("старое постоянное хранилище очищено; новая пара хранится в текущей вкладке", () => {
  assert.equal(window.localStorage.getItem("hd.tokens"), null);
  assert.deepEqual(JSON.parse(window.sessionStorage.getItem("hd.tokens")), A);
});

test("запоздавший 401 профиля не удаляет новую сессию и не меняет её профиль", async () => {
  const old = getSession();
  const delay = deferred();
  global.fetch = () => delay.promise;
  let applied = 0;
  let currentProfile;
  const loading = loadSessionProfile(old, getMe, () => { applied++; });
  const next = saveTokens(B);
  await loadSessionProfile(next, async () => user, (result) => { currentProfile = result.user; });
  delay.resolve(unauthorized());
  await loading;
  assert.equal(applied, 0);
  assert.equal(currentProfile, user);
  assert.equal(getSession(), next);
  assert.deepEqual(getSession().tokens, B);
});

test("запоздавший успешный профиль тоже игнорируется", async () => {
  const delay = deferred();
  global.fetch = () => delay.promise;
  const request = loadSessionProfile(getSession(), getMe, () => assert.fail("старый профиль применён"));
  saveTokens(B);
  delay.resolve(response(user));
  await request;
  assert.deepEqual(getSession().tokens, B);
});

test("два параллельных 401 делят refresh; поздний 401 использует уже обновлённую пару", async () => {
  const first = deferred();
  const second = deferred();
  const refresh = deferred();
  let requests = 0, refreshes = 0;
  global.fetch = async (url, init) => {
    if (url.endsWith("/auth/refresh")) { refreshes++; assert.deepEqual(body(init), { refreshToken: A.refreshToken }); return refresh.promise; }
    if (authorization(init) === "Bearer a1") {
      requests++;
      return requests === 1 ? first.promise : requests === 2 ? unauthorized() : second.promise;
    }
    assert.equal(authorization(init), "Bearer a2");
    return response(user);
  };
  const initial = getSession();
  const p1 = getMe(); const p2 = getMe(); const late = getMe();
  first.resolve(unauthorized());
  await until(() => refreshes === 1);
  // Даём обоим ранним 401 присоединиться к общей операции.
  await new Promise((r) => setImmediate(r));
  refresh.resolve(response(ROTATED));
  await Promise.all([p1, p2]);
  second.resolve(unauthorized());
  await late;
  assert.equal(refreshes, 1);
  assert.equal(getSession(), initial);
  assert.deepEqual(getSession().tokens, ROTATED);
});

test("refresh старой сессии не перезаписывает новый вход", async () => {
  const delay = deferred(); let started = false;
  global.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) { started = true; return delay.promise; }
    return unauthorized();
  };
  const old = getMe();
  const rejected = assert.rejects(old, { code: "SESSION_CHANGED" });
  await until(() => started);
  saveTokens(B);
  delay.resolve(response(ROTATED));
  await rejected;
  assert.deepEqual(getSession().tokens, B);
});

test("logout ждёт ротацию, отзывает новую пару старой сессии и не удаляет новый вход", async () => {
  const refresh = deferred(); const logout = deferred();
  let started = false; let revoked;
  const active = new Set([A.refreshToken]);
  global.fetch = async (url, init) => {
    if (url.endsWith("/auth/refresh")) {
      started = true;
      return refresh.promise.then((res) => { active.delete(A.refreshToken); active.add(ROTATED.refreshToken); return res; });
    }
    if (url.endsWith("/auth/logout")) {
      assert.equal(authorization(init), "Bearer a2");
      revoked = body(init).refreshToken;
      return logout.promise.then((res) => { active.delete(revoked); return res; });
    }
    return unauthorized();
  };
  const p = getMe();
  const rejected = assert.rejects(p, { code: "SESSION_CHANGED" });
  await until(() => started);
  const leaving = logoutSession();
  assert.equal(getSession(), null);
  saveTokens(B); active.add(B.refreshToken);
  refresh.resolve(response(ROTATED));
  await until(() => revoked !== undefined);
  assert.equal(revoked, ROTATED.refreshToken);
  logout.resolve(noContent());
  assert.equal(await leaving, true);
  await rejected;
  assert.deepEqual([...active], [B.refreshToken]);
  assert.deepEqual(getSession().tokens, B);
});

test("logout с просроченным access обновляет изолированную пару и отзывает новый refresh", async () => {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push([url, authorization(init), body(init)]);
    if (url.endsWith("/auth/refresh")) return response(ROTATED);
    return authorization(init) === "Bearer a1" ? unauthorized() : noContent();
  };
  assert.equal(await logoutSession(), true);
  assert.equal(getSession(), null);
  assert.deepEqual(calls, [
    ["/api/v1/auth/logout", "Bearer a1", { refreshToken: "r1" }],
    ["/api/v1/auth/refresh", undefined, { refreshToken: "r1" }],
    ["/api/v1/auth/logout", "Bearer a2", { refreshToken: "r2" }],
  ]);
});

test("при потере ответа refresh logout завершает сессию локально, но не обещает отзыв", async () => {
  const delay = deferred(); let started = false;
  global.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) { started = true; return delay.promise; }
    if (url.endsWith("/auth/logout")) return noContent(); // сервер мог отозвать только старый токен
    return unauthorized();
  };
  const pending = assert.rejects(getMe(), { code: "SESSION_CHANGED" });
  await until(() => started);
  const leaving = logoutSession();
  delay.resolve(new Response(null, { status: 503 }));
  assert.equal(await leaving, false);
  await pending;
  assert.equal(getSession(), null);
});

test("отклонённый refresh очищает только действующую сессию", async () => {
  global.fetch = async () => unauthorized();
  await assert.rejects(getMe(), { code: "SESSION_EXPIRED" });
  assert.equal(getSession(), null);
  assert.equal(window.sessionStorage.getItem("hd.tokens"), null);
});

test("повторный 401 после успешного refresh очищает сессию без бесконечной ротации", async () => {
  let n = 0;
  global.fetch = async (url) => url.endsWith("/refresh") ? (n++, response(ROTATED)) : unauthorized();
  await assert.rejects(getMe(), { code: "SESSION_EXPIRED" });
  assert.equal(n, 1);
  assert.equal(getSession(), null);
});

test("сетевые ошибки, 5xx и некорректный refresh не выбрасывают пользователя", async () => {
  for (const fail of [() => { throw new Error("offline"); }, () => new Response(null, { status: 503 }), () => response({})]) {
    global.fetch = async (url) => url.endsWith("/refresh") ? fail() : unauthorized();
    await assert.rejects(getMe(), { code: "SESSION_REFRESH_FAILED" });
    assert.deepEqual(getSession().tokens, A);
  }
});

test("403 не запускает refresh, а 401 публичного login не уничтожает сессию", async () => {
  let calls = 0;
  global.fetch = async (url, init) => {
    calls++;
    if (url.endsWith("/login")) { assert.equal(authorization(init), undefined); return unauthorized(); }
    return Response.json({ message: "Нет доступа" }, { status: 403 });
  };
  await assert.rejects(apiRequest("GET", "/admin/users"), { status: 403 });
  await assert.rejects(login("user@example.com", "password"), { status: 401 });
  assert.equal(calls, 2);
  assert.deepEqual(getSession().tokens, A);
});

test("списки заявок используют PageResponse.content, в summary нет description", async () => {
  const ticket = { id: "1", title: "Тема", number: "HD-1", status: "NEW", priority: "LOW", category: { code: "IT", name: "IT" }, assignee: null, createdAt: "2026-01-01", updatedAt: "2026-01-01" };
  const page = { content: [ticket], page: 1, size: 10, totalElements: 11, totalPages: 2 };
  global.fetch = async (url) => url.endsWith("/tickets/1") ? response({ ...ticket, description: "Детали" }) : response(page);
  assert.deepEqual(await listTickets({ page: 1 }), page);
  assert.deepEqual(await listQueue(), page);
  assert.equal((await getTicket("1")).description, "Детали");
  global.fetch = async () => response({ items: [ticket] });
  await assert.rejects(listTickets(), { code: "INVALID_RESPONSE" });
});

test("API админ-панели соответствует DTO и URL backend", async () => {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body && body(init) });
    if (url.startsWith("/api/v1/admin/users?")) return response({ content: [user], page: 0, size: 20, totalElements: 1, totalPages: 1 });
    return url === "/api/v1/admin/categories" && init.method === "GET" ? response([]) : response({});
  };
  await listAdminUsers({ page: 0, size: 20, role: "ADMIN", enabled: false, search: "Test" });
  await changeUserRole("1", "SUPPORT");
  await changeUserEnabled("1", false);
  await listAdminCategories();
  await createCategory({ code: "IT", name: "IT", description: null });
  await updateCategory("2", { name: "Other", description: "" });
  await changeCategoryActive("2", false);
  assert.deepEqual(calls, [
    { url: "/api/v1/admin/users?page=0&size=20&role=ADMIN&enabled=false&search=Test&sort=createdAt%2Cdesc", method: "GET", body: undefined },
    { url: "/api/v1/admin/users/1/role", method: "PATCH", body: { role: "SUPPORT" } },
    { url: "/api/v1/admin/users/1/enabled", method: "PATCH", body: { enabled: false } },
    { url: "/api/v1/admin/categories", method: "GET", body: undefined },
    { url: "/api/v1/admin/categories", method: "POST", body: { code: "IT", name: "IT", description: null } },
    { url: "/api/v1/admin/categories/2", method: "PATCH", body: { name: "Other", description: "" } },
    { url: "/api/v1/admin/categories/2/active", method: "PATCH", body: { active: false } },
  ]);
});

const {
  listMyTickets, getCriticalQueueCount, takeTicketVersion, cancelTicket, closeTicket,
  changeTicketStatus, changeTicketPriority, changeTicketCategory, assignTicket,
  listTicketComments, addTicketComment, listTicketHistory,
} = require("../src/entities/ticket/api/ticketApi");
const { ticketPermissions, staffStatusOptions, isTerminal } = require("../src/features/ticket-workspace/model/permissions");

const sampleTicket = {
  id: "ticket-1", number: "HD-1", title: "Тема", description: "Описание",
  status: "NEW", priority: "LOW", category: { code: "OTHER", name: "Другое" },
  author: { id: "author", displayName: "Автор" }, assignee: null,
  createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z",
  version: 7, resolvedAt: null, closedAt: null, cancelledAt: null,
};
const author = { id: "author", role: "USER" };
const otherUser = { id: "other", role: "USER" };
const support = { id: "support", role: "SUPPORT" };
const admin = { id: "admin", role: "ADMIN" };

test("фильтры общего списка и мои заявки передают поддерживаемые backend параметры", async () => {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, method: init.method });
    return response({ content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 });
  };
  await listTickets({ page: 0, size: 10, status: "WAITING_FOR_USER", category: "HARDWARE", priority: "HIGH", sort: "updatedAt,desc" });
  await listMyTickets({ page: 0, size: 10, sort: "createdAt,desc" });
  await listMyTickets({ page: 2, size: 10, status: "CLOSED", sort: "updatedAt,desc" });
  assert.deepEqual(calls, [
    { url: "/api/v1/tickets?page=0&size=10&status=WAITING_FOR_USER&priority=HIGH&category=HARDWARE&sort=updatedAt%2Cdesc", method: "GET" },
    { url: "/api/v1/support/my-tickets?page=0&size=10&sort=createdAt%2Cdesc", method: "GET" },
    { url: "/api/v1/support/my-tickets?page=2&size=10&status=CLOSED&sort=updatedAt%2Cdesc", method: "GET" },
  ]);
});

test("счётчик критичных использует totalElements, а не количество на странице", async () => {
  global.fetch = async (url, init) => {
    assert.equal(url, "/api/v1/support/queue?page=0&size=1&priority=CRITICAL");
    assert.equal(init.method, "GET");
    return response({ content: [{ ...sampleTicket, priority: "CRITICAL" }], page: 0, size: 1, totalElements: 37, totalPages: 37 });
  };
  assert.equal(await getCriticalQueueCount(), 37);
  global.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(getCriticalQueueCount(), { status: 503 });
});

test("комментарии: пагинация, публичная и внутренняя запись; история — массив", async () => {
  const comment = { id: "c1", ticketId: sampleTicket.id, author: { id: author.id, displayName: "Автор", role: "USER" }, text: "Ответ", internal: false, createdAt: sampleTicket.createdAt };
  const page = { content: [comment], page: 1, size: 20, totalElements: 21, totalPages: 2 };
  const event = { eventType: "COMMENT_ADDED", fieldName: null, oldValue: null, newValue: "c1", changedBy: sampleTicket.author, createdAt: sampleTicket.createdAt };
  const requests = [];
  global.fetch = async (url, init) => {
    requests.push({ url, method: init.method, body: init.body ? body(init) : undefined });
    return url.includes("/history") ? response([event]) : init.method === "GET" ? response(page) : response({ ...comment, ...body(init) });
  };
  assert.deepEqual(await listTicketComments(sampleTicket.id, 1, 20), page);
  assert.equal((await addTicketComment(sampleTicket.id, "Ответ")).internal, false);
  assert.equal((await addTicketComment(sampleTicket.id, "Внутренний", true)).internal, true);
  assert.deepEqual(await listTicketHistory(sampleTicket.id), [event]);
  assert.deepEqual(requests, [
    { url: "/api/v1/tickets/ticket-1/comments?page=1&size=20", method: "GET", body: undefined },
    { url: "/api/v1/tickets/ticket-1/comments", method: "POST", body: { text: "Ответ", internal: false } },
    { url: "/api/v1/tickets/ticket-1/comments", method: "POST", body: { text: "Внутренний", internal: true } },
    { url: "/api/v1/tickets/ticket-1/history", method: "GET", body: undefined },
  ]);
  global.fetch = async () => response({ content: [] });
  await assert.rejects(listTicketHistory(sampleTicket.id), { code: "INVALID_RESPONSE" });
});

test("версии и DTO операций карточки заявки совпадают с TicketController", async () => {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push([url, init.method, body(init)]);
    return response({ ...sampleTicket, version: 8 });
  };
  assert.equal((await takeTicketVersion("ticket-1", 7)).version, 8);
  await cancelTicket("ticket-1", 8);
  await closeTicket("ticket-1", 9);
  await changeTicketStatus("ticket-1", "WAITING_FOR_USER", 10);
  await changeTicketPriority("ticket-1", "CRITICAL", 11);
  await changeTicketCategory("ticket-1", "HARDWARE", 12);
  await assignTicket("ticket-1", "employee-1", 13);
  assert.deepEqual(calls, [
    ["/api/v1/tickets/ticket-1/take", "POST", { version: 7 }],
    ["/api/v1/tickets/ticket-1/cancel", "POST", { version: 8 }],
    ["/api/v1/tickets/ticket-1/close", "POST", { version: 9 }],
    ["/api/v1/tickets/ticket-1/status", "PATCH", { status: "WAITING_FOR_USER", version: 10 }],
    ["/api/v1/tickets/ticket-1/priority", "PATCH", { priority: "CRITICAL", version: 11 }],
    ["/api/v1/tickets/ticket-1/category", "PATCH", { categoryCode: "HARDWARE", version: 12 }],
    ["/api/v1/tickets/ticket-1/assign", "POST", { assigneeId: "employee-1", version: 13 }],
  ]);
});

test("409 конфликт версии не повторяет мутацию автоматически, передаётся UI", async () => {
  let n = 0;
  global.fetch = async () => { n++; return Response.json({ code: "VERSION_CONFLICT", message: "Заявка изменена" }, { status: 409 }); };
  await assert.rejects(changeTicketPriority("ticket-1", "HIGH", 7), { status: 409, code: "VERSION_CONFLICT" });
  assert.equal(n, 1);
  assert.deepEqual(getSession().tokens, A);
});

test("USER может отменить только свою NEW без исполнителя и закрыть только свою RESOLVED", () => {
  assert.deepEqual(ticketPermissions(author, sampleTicket), {
    staff: false, canComment: true, canEdit: false, canAssign: false, canTake: false, canCancel: true, canClose: false, statusOptions: [],
  });
  assert.equal(ticketPermissions(author, { ...sampleTicket, assignee: { id: support.id } }).canCancel, false);
  assert.equal(ticketPermissions(author, { ...sampleTicket, status: "IN_PROGRESS" }).canCancel, false);
  assert.equal(ticketPermissions(author, { ...sampleTicket, status: "RESOLVED" }).canClose, true);
  assert.equal(ticketPermissions(otherUser, { ...sampleTicket, status: "RESOLVED" }).canClose, false);
  assert.equal(ticketPermissions(otherUser, sampleTicket).canComment, false);
  assert.equal(ticketPermissions(otherUser, sampleTicket).canCancel, false);
});

test("SUPPORT и ADMIN видят только разрешённые переходы; assign только ADMIN", () => {
  assert.equal(ticketPermissions(support, sampleTicket).canTake, true);
  assert.equal(ticketPermissions(support, sampleTicket).canAssign, false);
  assert.equal(ticketPermissions(support, sampleTicket).canCancel, false);
  assert.equal(ticketPermissions(support, { ...sampleTicket, status: "RESOLVED" }).canClose, false);
  assert.equal(ticketPermissions(admin, sampleTicket).canAssign, true);
  assert.equal(ticketPermissions(admin, sampleTicket).canCancel, true);
  assert.equal(ticketPermissions(admin, { ...sampleTicket, status: "RESOLVED" }).canClose, true);
  const expected = {
    NEW: [],
    IN_PROGRESS: ["WAITING_FOR_USER", "RESOLVED"],
    WAITING_FOR_USER: ["IN_PROGRESS"],
    RESOLVED: ["IN_PROGRESS"],
    CLOSED: [],
    CANCELLED: [],
  };
  for (const [status, moves] of Object.entries(expected)) {
    assert.deepEqual(staffStatusOptions(status), moves);
    assert.deepEqual(ticketPermissions(support, { ...sampleTicket, status }).statusOptions, moves);
    assert.deepEqual(ticketPermissions(admin, { ...sampleTicket, status }).statusOptions, moves);
    assert.deepEqual(ticketPermissions(author, { ...sampleTicket, status }).statusOptions, []);
  }
});

test("CLOSED и CANCELLED доступны только для чтения всем ролям", () => {
  for (const status of ["CLOSED", "CANCELLED"]) {
    assert.equal(isTerminal(status), true);
    for (const user of [author, support, admin]) {
      const p = ticketPermissions(user, { ...sampleTicket, status });
      assert.equal(p.canComment, false);
      assert.equal(p.canEdit, false);
      assert.equal(p.canAssign, false);
      assert.equal(p.canCancel, false);
      assert.equal(p.canClose, false);
      assert.equal(p.canTake, false);
      assert.deepEqual(p.statusOptions, []);
    }
  }
});
