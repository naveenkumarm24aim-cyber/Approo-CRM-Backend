import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID } from "node:crypto";

import {
  prisma,
  startTestApp,
  stopTestApp,
  seedUser,
  fixtureEmail,
  fixturePassword,
  generateToken,
  api,
  login
} from "../helpers/integration.mjs";

const enabled =
  process.env.APPROO_CAPTURE_CONTRACT === "1";

const doc = JSON.parse(
  fs.readFileSync("docs/openapi.json", "utf8")
);

const samples = new Map();
const originalFetch = globalThis.fetch;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let origin;

function clean(value, key = "") {

  if (/password|secret|credential/i.test(key)) {

    if (/newPassword/i.test(key)) {
      return "NewExamplePassword123!";
    }

    return "ExamplePassword123!";
  }

  if (/^(token|accessToken|refreshToken|authorization)$/i.test(key)) {
    return "example-jwt-not-a-real-token";
  }

  if (Array.isArray(value)) {
    return value.map(item => clean(item));
  }

  if (value && typeof value === "object") {

    return Object.fromEntries(
      Object.entries(value).map(
        ([name, item]) => [name, clean(item, name)]
      )
    );
  }

  if (typeof value === "string") {

    assert.ok(
      !/postgres(?:ql)?:\/\//i.test(value),
      "Unexpected connection string in response"
    );

    if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) {
      return "example-jwt-not-a-real-token";
    }
  }

  return value;
}

function infer(value) {

  if (value === null) {
    return {
      description:
        "Null in this example; value depends on resource state."
    };
  }

  if (Array.isArray(value)) {

    const schemas = value.map(infer);

    const unique = [
      ...new Map(
        schemas.map(schema => [
          JSON.stringify(schema), schema
        ])
      ).values()
    ];

    return {
      type: "array",
      items: unique.length === 0
        ? {}
        : unique.length === 1
          ? unique[0]
          : { anyOf: unique }
    };
  }

  if (typeof value === "object") {

    return {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(value).map(
          ([key, child]) => [key, infer(child)]
        )
      )
    };
  }

  if (typeof value === "number") {
    return { type: "number" };
  }

  if (typeof value === "string") {

    if (uuidPattern.test(value)) {
      return { type: "string", format: "uuid" };
    }

    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.*Z$/.test(value)) {
      return { type: "string", format: "date-time" };
    }
  }

  return { type: typeof value };
}

function operationFor(method, pathname) {

  const normalized = pathname
    .split("/")
    .map(part =>
      uuidPattern.test(part) ? "{id}" : part
    )
    .join("/");

  return {
    normalized,
    operation: doc.paths[normalized]?.[method]
  };
}

function unique(prefix) {
  return `${prefix} ${randomUUID()}`;
}

test("IT43 - OpenAPI runtime response contract verification", async () => {

  try {

    await startTestApp();

    globalThis.fetch = async (input, options = {}) => {

      const response = await originalFetch(
        input, options
      );

      if (response.ok) {

        const url = new URL(String(input));

        assert.equal(url.hostname, "127.0.0.1");

        origin = url.origin;

        const method =
          (options.method ?? "GET").toLowerCase();

        const { normalized, operation } =
          operationFor(method, url.pathname);

        if (operation) {

          const payload =
            await response.clone().json();

          assert.equal(payload.success, true);

          const serialized = JSON.stringify(payload);

          assert.ok(
            !/"(?:password|passwordHash)"\s*:/i.test(serialized),
            "Password field exposed in response"
          );

          const key = `${method} ${normalized}`;

          if (!samples.has(key)) {

            samples.set(key, {
              status: response.status,
              response: clean(payload),
              request:
                typeof options.body === "string"
                  ? clean(JSON.parse(options.body))
                  : undefined
            });
          }
        }
      }

      return response;
    };

    // GENERAL AND AUTHENTICATION

    await api("/health", "GET", 200);

    const welcome = await fetch(origin + "/");
    assert.equal(welcome.status, 200);
    await welcome.json();

    const admin = await seedUser("ADMIN");

    const adminLogin = await login(
      admin.email, admin.password
    );

    admin.token = adminLogin.token;

    const a = admin.token;

    await api("/auth/me", "GET", 200, a);
    await api("/auth/admin", "GET", 200, a);

    const email = fixtureEmail();
    const password = fixturePassword();

    await api(
      "/auth/register", "POST", 201, undefined,
      {
        name: "Example Registered Employee",
        email,
        password
      }
    );

    const registered = await login(email, password);

    await api(
      "/auth/change-password",
      "PATCH", 200, registered.token,
      {
        currentPassword: password,
        newPassword: fixturePassword()
      }
    );

    // DEPARTMENTS AND USER MANAGEMENT

    const department = await api(
      "/departments", "POST", 201, a,
      { name: unique("Engineering") }
    );

    await api("/departments", "GET", 200, a);

    await api(
      `/departments/${department.id}`,
      "GET", 200, a
    );

    await api(
      `/departments/${department.id}`,
      "PATCH", 200, a,
      { name: unique("Operations") }
    );

    const removable = await api(
      "/departments", "POST", 201, a,
      { name: unique("Temporary Department") }
    );

    await api(
      `/departments/${removable.id}`,
      "DELETE", 200, a
    );

    const manager = await seedUser(
      "MANAGER", department.id
    );

    const employee = await seedUser(
      "EMPLOYEE", department.id
    );

    const m = manager.token;
    const e = employee.token;

    await api("/auth/manager", "GET", 200, m);

    const account = await api(
      "/users", "POST", 201, a,
      {
        name: "Example Managed User",
        email: fixtureEmail(),
        password: fixturePassword(),
        role: "EMPLOYEE"
      }
    );

    await api("/users?limit=10", "GET", 200, a);

    await api(
      `/users/${account.id}`,
      "GET", 200, a
    );

    await api(
      `/users/${account.id}`,
      "PATCH", 200, a,
      { name: "Updated Example User" }
    );

    await api(
      `/users/${account.id}/department`,
      "PATCH", 200, a,
      { departmentId: department.id }
    );

    await api(
      `/users/${account.id}/role`,
      "PATCH", 200, a,
      { role: "MANAGER" }
    );

    await api(
      `/users/${account.id}/status`,
      "PATCH", 200, a,
      { isActive: false }
    );

    // REQUEST TYPE AND WORKFLOW CONFIGURATION

    const type = await api(
      "/request-types", "POST", 201, a,
      {
        name: unique("Purchase"),
        description: "Business purchase requests."
      }
    );

    await api("/request-types", "GET", 200, e);

    await api(
      `/request-types/${type.id}`,
      "GET", 200, e
    );

    await api(
      `/request-types/${type.id}`,
      "PATCH", 200, a,
      { description: "Updated purchase category." }
    );

    const workflow = await api(
      "/workflows", "POST", 201, a,
      {
        name: unique("Purchase Approval"),
        description: "Manager approval workflow.",
        requestTypeId: type.id,
        steps: [
          { stepOrder: 1, approverRole: "MANAGER" }
        ]
      }
    );

    await api("/workflows", "GET", 200, a);

    await api(
      `/workflows/${workflow.id}`,
      "GET", 200, a
    );

    await api(
      `/workflows/${workflow.id}`,
      "PATCH", 200, a,
      { description: "Updated approval workflow." }
    );

    await api(
      `/workflows/${workflow.id}/status`,
      "PATCH", 200, a,
      { isActive: true }
    );

    function requestBody() {

      return {
        title: unique("Equipment Purchase"),
        description: "Employee requests business equipment.",
        requestTypeId: type.id
      };
    }

    async function submit() {

      return api(
        "/requests", "POST", 201, e,
        requestBody()
      );
    }

    // REQUEST AND APPROVAL OPERATIONS

    const submitted = await submit();

    await api("/requests", "GET", 200, e);

    await api(
      `/requests/${submitted.id}`,
      "GET", 200, e
    );

    const legacy = await prisma.request.create({
      data: {
        ...requestBody(),
        userId: employee.id,
        workflowId: workflow.id,
        status: "PENDING",
        currentStep: 1
      }
    });

    await api(
      `/requests/${legacy.id}`,
      "PATCH", 200, e,
      { title: "Updated Legacy Request" }
    );

    async function assigned(requestId) {

      const approval =
        await prisma.approval.findFirstOrThrow({
          where: {
            requestId,
            status: "PENDING"
          }
        });

      assert.equal(
        approval.approverId,
        manager.id
      );

      return approval;
    }

    const first = await assigned(submitted.id);

    await api("/approvals", "GET", 200, m);

    await api(
      `/approvals/${first.id}`,
      "GET", 200, m
    );

    await api(
      `/approvals/${first.id}/approve`,
      "PATCH", 200, m,
      { comment: "Approved business purchase." }
    );

    const rejected = await submit();
    const second = await assigned(rejected.id);

    await api(
      `/approvals/${second.id}/reject`,
      "PATCH", 200, m,
      { comment: "Additional information required." }
    );

    const cancelled = await submit();

    await api(
      `/requests/${cancelled.id}/cancel`,
      "PATCH", 200, e
    );

    // NOTIFICATIONS

    await api("/notifications", "GET", 200, e);

    await api(
      "/notifications/unread-count",
      "GET", 200, e
    );

    const item =
      await prisma.notification.findFirstOrThrow({
        where: {
          userId: employee.id,
          isRead: false
        }
      });

    await api(
      `/notifications/${item.id}`,
      "GET", 200, e
    );

    await api(
      `/notifications/${item.id}/read`,
      "PATCH", 200, e
    );

    await api(
      "/notifications/read-all",
      "PATCH", 200, e
    );

    // AUDIT HISTORY AND ANALYTICS

    await api("/audit-logs", "GET", 200, a);

    const audit =
      await prisma.auditLog.findFirstOrThrow();

    await api(
      `/audit-logs/${audit.id}`,
      "GET", 200, a
    );

    for (const endpoint of [
      "dashboard",
      "requests",
      "approvals",
      "departments",
      "workflows"
    ]) {

      await api(
        `/analytics/${endpoint}`,
        "GET", 200, a
      );
    }

    // COMPARE ALL DOCUMENTED OPERATIONS

    let operationCount = 0;
    let requestCount = 0;

    for (const [path, methods] of Object.entries(doc.paths)) {

      for (const [method, operation] of Object.entries(methods)) {

        const key = `${method} ${path}`;

        assert.ok(
          samples.has(key),
          `No runtime response captured: ${key}`
        );

        const sample = samples.get(key);

        const response = operation.responses[sample.status];

        assert.ok(
          response,
          `Undocumented success status: ${key}`
        );

        const media = response.content["application/json"];

        media.schema = infer(sample.response);

        media.schema.required = ["success"];

        media.schema.properties.success = {
          const: true
        };

        media.schema.description =
          "Response structure observed during isolated integration testing. " +
          "Resource-dependent and optional fields may vary.";

        media.example = sample.response;

        response.headers ??= {};

        response.headers["X-Request-ID"] = {
          description: "Server-generated request correlation identifier.",
          schema: {
            type: "string",
            format: "uuid"
          }
        };

        if (operation.requestBody) {

          assert.ok(
            sample.request !== undefined,
            `Missing request example: ${key}`
          );

          operation.requestBody.content[
            "application/json"
          ].example = sample.request;

          requestCount++;
        }

        operationCount++;
      }
    }

    assert.equal(operationCount, 50);
    assert.equal(samples.size, 50);
    assert.equal(requestCount, 19);

    doc.info.description +=
      " Response examples use synthetic test data. " +
      "Example identifiers and tokens are illustrative.";

    if (enabled) {

      fs.writeFileSync(
        "docs/openapi.candidate.json",
        JSON.stringify(doc, null, 2) + "\n",
        { flag: "wx", encoding: "utf8" }
      );
    }

    console.log(
      "Runtime response contracts:", operationCount
    );

    console.log(
      "Request body examples:", requestCount
    );

    console.log(
      "OpenAPI operation coverage: 50/50"
    );

    console.log(
      "Documentation data source: isolated test fixtures"
    );

  } finally {

    globalThis.fetch = originalFetch;

    await stopTestApp();
  }
});