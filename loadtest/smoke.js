import http from "k6/http";
import { Counter } from "k6/metrics";
import { check, fail } from "k6";

const completed = new Counter("completed_ticket_cycles");
const BASE_URL = __ENV.BASE_URL || "http://localhost:8080";

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: {
    completed_ticket_cycles: ["count==1"],
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
  },
};

export default function () {
  completed.add(0);
  const health = http.get(`${BASE_URL}/health`);
  check(health, {
    "health 200": (r) => r.status === 200,
    "health UP": (r) => r.json("status") === "UP",
  });

  const docs = http.get(`${BASE_URL}/v3/api-docs`);
  check(docs, {
    "openapi 200": (r) => r.status === 200,
    "openapi has paths": (r) => Object.keys(r.json("paths") || {}).length > 0,
  });

  const email = `user-${Date.now()}@smoke.test`;
  const password = "SmokeTest123";
  api("POST", "/auth/register", null, { email, password, displayName: "Smoke User" }, 201);
  const user = api("POST", "/auth/login", null, { email, password }).accessToken;
  const agent = api("POST", "/auth/login", null, { email: "support@smoke.test", password }).accessToken;

  const ticket = api("POST", "/tickets", user, {
    title: "VPN", description: "Нет подключения",
  }, 201);
  const path = `/tickets/${ticket.id}`;
  function expectStatus(result, status) {
    if (!check(result, {
      [`ticket ${status}`]: (t) => t.id === ticket.id && t.status === status && Number.isInteger(t.version),
    })) fail(`Expected ${status}`);
    return { version: result.version };
  }

  let version = expectStatus(ticket, "NEW");
  version = expectStatus(api("POST", path + "/take", agent, version), "IN_PROGRESS");
  expectStatus(api("PATCH", path + "/status", agent, {
    ...version, status: "WAITING_FOR_USER",
  }), "WAITING_FOR_USER");
  api("POST", path + "/comments", user, { text: "Прилагаю подробности" }, 201);
  version = expectStatus(api("GET", path, agent), "IN_PROGRESS");
  version = expectStatus(api("PATCH", path + "/status", agent, {
    ...version, status: "RESOLVED",
  }), "RESOLVED");
  expectStatus(api("POST", path + "/close", user, version), "CLOSED");
  expectStatus(api("GET", path, user), "CLOSED");
  completed.add(1);
}

function api(method, path, token, body, expected = 200) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const url = BASE_URL + (__ENV.API_PREFIX || "/api/v1") + path;
  const response = http.request(method, url, body ? JSON.stringify(body) : null, { headers });
  const label = `${method} ${path} ${expected}`;
  if (!check(response, { [label]: (r) => r.status === expected })) {
    fail(`${label}, received ${response.status}`);
  }
  return response.json();
}
