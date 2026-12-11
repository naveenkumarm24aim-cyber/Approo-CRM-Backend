import fs from "node:fs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { z } from "zod";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL =
  "postgresql://unit_test:unit_test@127.0.0.1:1/approo_unit_test";
process.env.CORS_ALLOWED_ORIGINS = "";

const roles = {
  public: [],
  admin: ["ADMIN"],
  manager: ["ADMIN", "MANAGER"],
  all: ["ADMIN", "MANAGER", "EMPLOYEE"]
};

const groups = [
  ["General", "", "", [
    ["get", "/", "API welcome", "public"],
    ["get", "/api/v1/health", "Application liveness", "public"]
  ]],
  ["Authentication", "auth", "auth", [
    ["post", "/register", "Register employee", "public", "registerSchema", "", 201],
    ["post", "/login", "Login and obtain JWT", "public", "loginSchema"],
    ["get", "/me", "Current authenticated user", "all"],
    ["patch", "/change-password", "Change password", "all", "changePasswordSchema"],
    ["get", "/admin", "Administrator access check", "admin"],
    ["get", "/manager", "Manager access check", "manager"]
  ]],
  ["Users", "users", "user", [
    ["post", "/", "Create user", "admin", "createUserSchema", "", 201],
    ["get", "/", "List users", "admin", "", "userQuerySchema"],
    ["get", "/:id", "Get user", "admin"],
    ["patch", "/:id", "Update user", "admin", "updateUserSchema"],
    ["patch", "/:id/role", "Change user role", "admin", "updateRoleSchema"],
    ["patch", "/:id/status", "Change account status", "admin", "updateStatusSchema"],
    ["patch", "/:id/department", "Assign department", "admin", "assignDepartmentSchema"]
  ]],
  ["Departments", "departments", "department", [
    ["post", "/", "Create department", "admin", "createDepartmentSchema", "", 201],
    ["get", "/", "List departments", "admin", "", "departmentQuerySchema"],
    ["get", "/:id", "Get department", "admin"],
    ["patch", "/:id", "Update department", "admin", "updateDepartmentSchema"],
    ["delete", "/:id", "Delete department", "admin"]
  ]],
  ["Request Types", "request-types", "requestType", [
    ["post", "/", "Create request type", "admin", "createRequestTypeSchema", "", 201],
    ["get", "/", "List request types", "all", "", "requestTypeQuerySchema"],
    ["get", "/:id", "Get request type", "all"],
    ["patch", "/:id", "Update request type", "admin", "updateRequestTypeSchema"]
  ]],
  ["Workflows", "workflows", "workflow", [
    ["post", "/", "Create inactive workflow", "admin", "createWorkflowSchema", "", 201],
    ["get", "/", "List workflows", "admin", "", "workflowQuerySchema"],
    ["get", "/:id", "Get workflow", "admin"],
    ["patch", "/:id", "Update workflow", "admin", "updateWorkflowSchema"],
    ["patch", "/:id/status", "Activate or deactivate workflow", "admin", "updateWorkflowStatusSchema"]
  ]],
  ["Requests", "requests", "request", [
    ["post", "/", "Submit request", "all", "createRequestSchema", "", 201],
    ["get", "/", "List accessible requests", "all", "", "requestQuerySchema"],
    ["get", "/:id", "Get request", "all"],
    ["patch", "/:id", "Update eligible request", "all", "updateRequestSchema"],
    ["patch", "/:id/cancel", "Cancel request", "all"]
  ]],
  ["Approvals", "approvals", "approval", [
    ["get", "/", "List assigned approvals", "manager", "", "approvalQuerySchema"],
    ["get", "/:id", "Get assigned approval", "manager"],
    ["patch", "/:id/approve", "Approve request", "manager", "approveRequestSchema"],
    ["patch", "/:id/reject", "Reject request", "manager", "rejectRequestSchema"]
  ]],
  ["Notifications", "notifications", "notification", [
    ["get", "/", "List own notifications", "all", "", "notificationQuerySchema"],
    ["get", "/unread-count", "Unread notification count", "all"],
    ["patch", "/read-all", "Mark all own notifications read", "all"],
    ["patch", "/:id/read", "Mark notification read", "all"],
    ["get", "/:id", "Get notification", "all"]
  ]],
  ["Audit Logs", "audit-logs", "audit", [
    ["get", "/", "List audit logs", "admin", "", "auditLogQuerySchema"],
    ["get", "/:id", "Get audit record", "admin"]
  ]],
  ["Analytics", "analytics", "analytics",
    ["dashboard", "requests", "approvals", "departments", "workflows"]
      .map(name => [
        "get", "/" + name, name + " analytics",
        "admin", "", "analyticsQuerySchema"
      ])
  ]
];

const notes = {
  "/api/v1/auth/register": "Public registration is disabled in production.",
  "/api/v1/auth/login": "Returns a JWT access token. Login rate limits apply.",
  "/api/v1/auth/change-password": "Successful password changes invalidate old tokens.",
  "/api/v1/workflows": "New workflows require activation before use.",
  "/api/v1/requests": "Submission requires an active workflow and eligible approver. Administrators may list all requests; other users see their own.",
  "/api/v1/approvals": "Approvals are scoped to the assigned approver.",
  "/api/v1/notifications": "Notifications are scoped to their owner.",
  "/api/v1/health": "Liveness check, not database readiness."
};

const doc = {
  openapi: "3.1.0",
  info: {
    title: "Approo Backend API",
    version: "1.0.0",
    description: "Employee request and multi-level approval workflow platform. Runtime validation and business rules remain authoritative."
  },
  servers: [{ url: "/" }],
  tags: groups.map(([name]) => ({ name })),
  paths: {},
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT"
      }
    },
    schemas: {
      Success: {
        type: "object",
        required: ["success"],
        properties: {
          success: { const: true },
          message: { type: "string" },
          data: {}
        }
      },
      Error: {
        type: "object",
        required: ["success", "message"],
        properties: {
          success: { const: false },
          message: { type: "string" },
          errors: { type: "array", items: {} }
        }
      }
    }
  }
};

const modules = new Map();

async function convert(module, name) {
  if (!modules.has(module)) {
    modules.set(module, await import(
      `../src/validators/${module}.validator.ts`
    ));
  }

  const validator = modules.get(module)[name];
  assert.ok(validator, `Missing validator: ${module}.${name}`);

  const schema = z.toJSONSchema(validator, {
    io: "input",
    unrepresentable: "any"
  });

  delete schema.$schema;
  return schema;
}

function response(description, success) {
  return {
    description,
    content: {
      "application/json": {
        schema: {
          $ref: "#/components/schemas/" + (success ? "Success" : "Error")
        }
      }
    }
  };
}

let count = 0;
let bodyCount = 0;
let queryCount = 0;

for (const [tag, prefix, module, routes] of groups) {

  for (const [method, route, summary, access, body, query, status = 200] of routes) {

    const path = (prefix
      ? "/api/v1/" + prefix + (route === "/" ? "" : route)
      : route
    ).replace(/:id\b/g, "{id}");

    const allowed = roles[access];

    const operation = {
      tags: [tag],
      summary,
      operationId: method + "_" + path.replace(/[^a-zA-Z0-9]+/g, "_"),
      description: [
        allowed.length
          ? "Allowed roles: " + allowed.join(", ")
          : "No authentication required.",
        notes[path] ?? ""
      ].join("\n\n"),
      security: allowed.length ? [{ bearerAuth: [] }] : [],
      "x-allowed-roles": allowed,
      responses: {
        [status]: response("Successful operation", true),
        403: response("Access denied or origin rejected", false),
        500: response("Internal server error", false)
      }
    };

    if (allowed.length) {
      operation.responses[401] = response("Unauthorized", false);
    }

    if (path.startsWith("/api/v1")) {
      operation.responses[429] = response("Too many requests", false);
    }

    const parameters = [];

    if (path.includes("{id}")) {
      parameters.push({
        name: "id",
        in: "path",
        required: true,
        schema: { type: "string", format: "uuid" }
      });

      operation.responses[404] = response("Resource not found", false);
    }

    if (query) {
      const schema = await convert(module, query);

      assert.equal(schema.type, "object");

      for (const [name, original] of Object.entries(schema.properties ?? {})) {
        let field = original;

        if (name === "page") {
          field = { type: "integer", minimum: 1, maximum: 1000000, default: 1 };
        } else if (name === "limit") {
          field = { type: "integer", minimum: 1, maximum: 100, default: 10 };
        } else if (["from", "to"].includes(name)) {
          field = { type: "string", format: "date-time" };
        } else if (["isActive", "isRead"].includes(name)) {
          field = { type: "string", enum: ["true", "false"] };
        }

        parameters.push({
          name,
          in: "query",
          required: (schema.required ?? []).includes(name),
          schema: field
        });
      }

      queryCount++;
    }

    if (parameters.length) {
      operation.parameters = parameters;
      operation.responses[400] = response("Invalid parameters", false);
    }

    if (body) {
      const key = module + "_" + body;
      doc.components.schemas[key] = await convert(module, body);

      operation.requestBody = {
        required: body !== "approveRequestSchema",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/" + key }
          }
        }
      };

      operation.responses[400] = response("Invalid request body", false);
      operation.responses[413] = response("Request body too large", false);
      operation.responses[415] = response("Unsupported request encoding", false);

      bodyCount++;
    }

    if (method !== "get") {
      operation.responses[409] = response("Business rule conflict, where applicable", false);
    }

    if (path.endsWith("/auth/login")) {
      operation.responses[401] = response("Invalid credentials", false);
    }

    doc.paths[path] ??= {};
    assert.ok(!doc.paths[path][method]);

    doc.paths[path][method] = operation;
    count++;
  }
}

// Verify declared operations against actual route files.

const expected = new Set();

for (const [, prefix, module] of groups) {
  if (!prefix) continue;

  const source = fs.readFileSync(
    `src/routes/${module}.routes.ts`, "utf8"
  );

  for (const match of source.matchAll(
    /router\.(get|post|patch|delete|put)\s*\(\s*["']([^"']+)["']/g
  )) {
    const path = (
      "/api/v1/" + prefix +
      (match[2] === "/" ? "" : match[2])
    ).replace(/:id\b/g, "{id}");

    expected.add(`${match[1]} ${path}`);
  }
}

const app = fs.readFileSync("src/app.ts", "utf8");

for (const match of app.matchAll(
  /app\.(get|post|patch|delete|put)\s*\(\s*["']([^"']+)["']/g
)) {
  expected.add(`${match[1]} ${match[2]}`);
}

const documented = new Set(
  Object.entries(doc.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map(method => `${method} ${path}`)
  )
);

assert.deepEqual(
  [...documented].sort(),
  [...expected].sort(),
  "Documented routes do not match source routes"
);

assert.equal(count, 50);

fs.writeFileSync(
  "docs/openapi.json",
  JSON.stringify(doc, null, 2) + "\n",
  { encoding: "utf8", flag: "wx" }
);

console.log("OpenAPI version:", doc.openapi);
console.log("Documented operations:", count);
console.log("Documentation categories:", doc.tags.length);
console.log("Request body schemas:", bodyCount);
console.log("Query schema operations:", queryCount);
console.log("Source route parity: PASS");
console.log("JWT Bearer documentation: CONFIGURED");
console.log("Generated: docs/openapi.json");
console.log("OPENAPI SPECIFICATION GENERATED");