import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HttpMcpServer } from "../src/httpServer.js";
import { stubOfflineGarmin } from "./offlineGarmin.js";

describe("watch token scope", () => {
  const apiKey = "scope-test-api-key";
  const baseUrl = "http://127.0.0.1:3879";
  const previous = { ...process.env };
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "trainbud-scope-"));
  let server: HttpMcpServer;
  let token: string;
  let id: number;
  let appDb: typeof import("../src/appDb.js");

  before(async () => {
    process.env.GARMIN_EMAIL ??= "test@example.com";
    process.env.GARMIN_PASSWORD ??= "test-password";
    process.env.TRAINBUD_API_KEY = apiKey;
    process.env.TRAINBUD_PORT = "3879";
    process.env.TRAINBUD_HOST = "127.0.0.1";
    // Set before the imports, for a run of this file on its own.
    process.env.TRAINBUD_CACHE_PATH = path.join(directory, "cache.db");
    process.env.TRAINBUD_LOG_PATH = path.join(directory, "server.log");
    await stubOfflineGarmin();
    const mod = await import("../src/httpServer.js");
    appDb = await import("../src/appDb.js");
    ({ id, token } = appDb.createDeviceToken("scope-test"));
    server = mod.createHttpMcpServer();
    await server.start();
  });

  after(async () => {
    await server.close();
    appDb.revokeDeviceToken(id);
    process.env = previous;
  });

  const call = (method: string, path: string, bearer?: string) =>
    fetch(`${baseUrl}${path}`, {
      method,
      redirect: "manual",
      headers: {
        // One client per path, so the request limit never answers before the auth check.
        "x-forwarded-for": path,
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
    });

  const forbidden: [string, string][] = [
    ["POST", "/mcp"],
    ["GET", "/dashboard"],
    ["GET", "/voice"],
    ["GET", "/api/usage"],
    ["POST", "/api/transcribe"],
    ["POST", "/dashboard/pair/approve"],
    ["POST", "/dashboard/settings"],
    ["POST", "/dashboard/context"],
    ["POST", "/dashboard/context/close"],
    ["GET", "/dashboard/status"],
    ["GET", "/dashboard/selftest"],
    ["GET", "/api/selftest"],
    ["POST", "/dashboard/insight/regenerate"],
    ["GET", "/api/profile"],
    ["POST", "/api/profile"],
    ["DELETE", "/api/usage/features"],
    ["GET", "/api/speak/day"],
    ["GET", "/api/speak/insight"],
  ];

  it("is refused everywhere the watch never goes, in the header or the URL", async () => {
    for (const [method, path] of forbidden) {
      assert.equal((await call(method, path, token)).status, 401, `${method} ${path} header`);
      assert.equal((await call(method, `${path}?token=${token}`)).status, 401, `${method} ${path} query`);
    }
  });

  it("is not let in by path, case, query or method variants", async () => {
    // Only the watch routes may answer anything but a refusal; "/" is the public index.
    for (const path of [
      "/mcp/",
      "/MCP",
      "//mcp",
      "/api/prompt/../../mcp",
      "/api/prompt/%2e%2e/%2e%2e/dashboard",
      "/api/watch/../usage",
      "/dashboard/?x=/api/watch",
      "/api/profile/",
    ]) {
      for (const method of ["GET", "POST", "PUT", "DELETE"]) {
        const { status } = await call(method, path, token);
        const publicIndex = path === "//mcp" && status === 200;
        assert.ok(publicIndex || [401, 404, 405].includes(status), `${method} ${path} -> ${status}`);
      }
    }
  });

  it("cannot create a dashboard cookie", async () => {
    for (const path of ["/dashboard", "/voice"]) {
      const response = await call("GET", `${path}?token=${token}`);
      assert.equal(response.headers.get("set-cookie"), null, path);
    }
  });

  it("still reaches the watch routes until revoked", async () => {
    // Bad body or unknown job: past the auth check without starting any AI work.
    assert.equal((await call("POST", "/api/mute", token)).status, 400);
    assert.equal((await call("POST", "/api/prompt", token)).status, 400);
    assert.equal((await call("GET", "/api/prompt/nope", token)).status, 404);
    // GET: the route answers 405 to a POST before it looks at the credential.
    assert.equal((await call("GET", "/api/watch")).status, 401);
    assert.equal((await call("GET", "/api/watch", token)).status, 200);
    assert.equal(appDb.revokeDeviceToken(id), true);
    assert.equal((await call("GET", "/api/watch", token)).status, 401);
    assert.equal((await call("GET", "/api/prompt/nope", token)).status, 401);
  });

  it("leaves the master key on the dashboard", async () => {
    assert.equal((await call("GET", `/dashboard?token=${apiKey}`)).status, 302);
    assert.equal((await call("GET", "/api/usage", apiKey)).status, 200);
  });
});

describe("day ranges are capped", () => {
  it("refuses days and nights above 365 in the tool schemas", async () => {
    const { toolSchemas } = await import("../src/tools/index.js");
    const cases = [
      ["get_sleep_data", "nights"],
      ["get_heart_rate_trends", "days"],
      ["get_body_composition", "days"],
      ["get_stress_levels", "days"],
      ["get_vo2_max_trends", "days"],
      ["get_training_insights", "days"],
    ] as const;
    for (const [tool, field] of cases) {
      assert.equal(toolSchemas[tool].safeParse({ [field]: 365 }).success, true, tool);
      assert.equal(toolSchemas[tool].safeParse({ [field]: 366 }).success, false, tool);
    }
  });

  it("refuses the range itself for callers that skip the schema", async () => {
    const { getDateRange } = await import("../src/utils/helpers.js");
    assert.equal(getDateRange(365).length, 365);
    assert.throws(() => getDateRange(366), /365/);
  });
});
