import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { randomBytes } from "node:crypto";

const allowedOrigin = "https://app.example.com";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL =
  "postgresql://unit_test:unit_test@127.0.0.1:1/approo_unit_test";
process.env.CORS_ALLOWED_ORIGINS = allowedOrigin;

const { createSwaggerRouter } =
  await import("../../src/docs/swagger.ts");

const { createCorsMiddleware } =
  await import("../../src/config/cors.ts");

const { createSecurityHeaders } =
  await import("../../src/config/security.ts");

const {
  apiLimiter,
  loginLimiter,
  registerLimiter,
  passwordChangeLimiter
} = await import(
  "../../src/middlewares/rateLimit.middleware.ts"
);

// Every test server binds only to loopback.
// Port 0 requests an available ephemeral port.
// No real database connection is required.

async function withServer(app, callback) {
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => {
      resolve(instance);
    });
    instance.once("error", reject);
  });

  try {
    return await callback(server.address().port);
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => {
        if (error) reject(error);
        else resolve();
      });
      server.closeAllConnections();
    });
  }
}

function request(port, path = "/", options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1",
      port,
      path,
      method: options.method ?? "GET",
      agent: false,
      headers: {
        Connection: "close",
        ...options.headers
      }
    }, res => {
      const chunks = [];

      res.on("data", chunk => chunks.push(chunk));
      res.on("error", reject);

      res.on("end", () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8")
        });
      });
    });

    req.setTimeout(5000, () => {
      req.destroy(new Error("HTTP test timed out"));
    });

    req.on("error", reject);
    req.end();
  });
}

function swaggerApp(simulateRemote = false) {
  const app = express();

  if (simulateRemote) {
    // Synthetic remote address in the isolated test only.
    app.use((req, _res, next) => {
      Object.defineProperty(req.socket, "remoteAddress", {
        configurable: true,
        value: "192.0.2.10"
      });

      next();
    });
  }

  app.use("/docs", createSwaggerRouter());

  return app;
}

function corsApp() {
  const app = express();

  app.use(createCorsMiddleware([allowedOrigin]));

  app.get("/", (_req, res) => {
    res.json({ success: true });
  });

  return app;
}

// ========================================
// SWAGGER DOCUMENTATION
// ========================================

test("SWG01 - Local Swagger HTML and CSP", async () => {
  await withServer(swaggerApp(), async port => {
    const res = await request(port, "/docs/");

    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /text\/html/);
    assert.match(res.body, /Approo API Documentation/);
    assert.match(res.body, /swagger-ui-bundle\.js/);
    assert.match(res.body, /initializer\.js/);

    assert.equal(
      res.headers["cache-control"],
      "no-store"
    );

    assert.match(
      res.headers["content-security-policy"],
      /default-src 'none'/
    );

    assert.match(
      res.headers["content-security-policy"],
      /frame-ancestors 'none'/
    );
  });
});

test("SWG02 - OpenAPI version and operation count", async () => {
  await withServer(swaggerApp(), async port => {
    const res = await request(port, "/docs/openapi.json");

    assert.equal(res.status, 200);

    const specification = JSON.parse(res.body);
    assert.equal(specification.openapi, "3.1.0");

    const methods = new Set([
      "get", "post", "put", "patch",
      "delete", "head", "options", "trace"
    ]);

    const operations = Object.values(specification.paths)
      .flatMap(path => Object.keys(path))
      .filter(method => methods.has(method));

    assert.equal(operations.length, 50);
  });
});

test("SWG03 - Local CSS, JavaScript and secure initializer", async () => {
  await withServer(swaggerApp(), async port => {
    const css = await request(
      port,
      "/docs/swagger-ui.css"
    );

    const bundle = await request(
      port,
      "/docs/swagger-ui-bundle.js"
    );

    const initializer = await request(
      port,
      "/docs/initializer.js"
    );

    assert.equal(css.status, 200);
    assert.match(css.headers["content-type"], /text\/css/);
    assert.ok(css.body.length > 0);

    assert.equal(bundle.status, 200);
    assert.match(bundle.headers["content-type"], /javascript/);
    assert.ok(bundle.body.length > 0);

    assert.equal(initializer.status, 200);
    assert.match(initializer.headers["content-type"], /javascript/);

    assert.match(initializer.body, /persistAuthorization:\s*false/);
    assert.match(initializer.body, /queryConfigEnabled:\s*false/);
    assert.match(initializer.body, /validatorUrl:\s*null/);
  });
});

test("SWG04 - Untrusted Host header is denied", async () => {
  await withServer(swaggerApp(), async port => {
    const res = await request(port, "/docs/", {
      headers: { Host: "untrusted.example.com" }
    });

    assert.equal(res.status, 404);
    assert.equal(res.headers["cache-control"], "no-store");

    assert.deepEqual(JSON.parse(res.body), {
      success: false,
      message: "Route not found"
    });
  });
});

test("SWG05 - Non-loopback socket address is denied", async () => {
  await withServer(swaggerApp(true), async port => {
    const res = await request(port, "/docs/", {
      headers: { Host: "localhost" }
    });

    assert.equal(res.status, 404);

    assert.deepEqual(JSON.parse(res.body), {
      success: false,
      message: "Route not found"
    });
  });
});

// ========================================
// CORS PROTECTION
// ========================================

test("CORS01 - Requests without Origin remain supported", async () => {
  await withServer(corsApp(), async port => {
    const res = await request(port);

    assert.equal(res.status, 200);
    assert.equal(
      res.headers["access-control-allow-origin"],
      undefined
    );
    assert.match(res.headers.vary, /Origin/i);
  });
});

test("CORS02 - Allowed Origin and preflight requests", async () => {
  await withServer(corsApp(), async port => {
    const res = await request(port, "/", {
      headers: { Origin: allowedOrigin }
    });

    assert.equal(res.status, 200);

    assert.equal(
      res.headers["access-control-allow-origin"],
      allowedOrigin
    );

    assert.equal(
      res.headers["access-control-allow-credentials"],
      undefined
    );

    assert.match(
      res.headers["access-control-expose-headers"],
      /X-Request-ID/i
    );

    const preflight = await request(port, "/", {
      method: "OPTIONS",
      headers: {
        Origin: allowedOrigin,
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers":
          "Content-Type, Authorization"
      }
    });

    assert.equal(preflight.status, 204);

    assert.equal(
      preflight.headers["access-control-allow-origin"],
      allowedOrigin
    );

    assert.match(
      preflight.headers["access-control-allow-methods"],
      /PATCH/
    );

    assert.match(
      preflight.headers["access-control-allow-headers"],
      /Authorization/i
    );

    assert.equal(
      preflight.headers["access-control-max-age"],
      "600"
    );
  });
});

test("CORS03 - Untrusted and null Origins are rejected", async () => {
  await withServer(corsApp(), async port => {
    for (const origin of [
      "https://untrusted.example.com",
      "null"
    ]) {
      const res = await request(port, "/", {
        headers: { Origin: origin }
      });

      assert.equal(res.status, 403);
      assert.equal(res.headers["cache-control"], "no-store");

      assert.equal(
        res.headers["access-control-allow-origin"],
        undefined
      );

      assert.deepEqual(JSON.parse(res.body), {
        success: false,
        message: "Origin not allowed"
      });
    }
  });
});

// ========================================
// HTTP SECURITY HEADERS
// ========================================

test("SEC01 - Production security headers and HSTS", async () => {
  const app = express();

  app.disable("x-powered-by");
  app.use(createSecurityHeaders("production"));

  app.get("/", (_req, res) => res.json({ success: true }));

  await withServer(app, async port => {
    const res = await request(port);

    assert.equal(res.status, 200);

    assert.equal(
      res.headers["strict-transport-security"],
      "max-age=31536000"
    );

    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["referrer-policy"], "no-referrer");

    assert.equal(
      res.headers["cross-origin-resource-policy"],
      "same-origin"
    );

    assert.equal(res.headers["x-powered-by"], undefined);

    assert.match(
      res.headers["content-security-policy"],
      /default-src 'none'/
    );
  });
});

test("SEC02 - Development and test modes disable HSTS", async () => {
  for (const mode of ["development", "test"]) {
    const app = express();

    app.use(createSecurityHeaders(mode));

    app.get("/", (_req, res) => res.json({ success: true }));

    await withServer(app, async port => {
      const res = await request(port);

      assert.equal(res.status, 200);

      assert.equal(
        res.headers["strict-transport-security"],
        undefined
      );

      assert.equal(res.headers["x-frame-options"], "DENY");
      assert.equal(res.headers["x-content-type-options"], "nosniff");
    });
  }
});

// ========================================
// RATE LIMITING
// ========================================

test("RATE01 - API limit and safe CORS-aware 429 responses", async () => {
  const app = express();

  app.use(apiLimiter);

  app.get("/", (_req, res) => res.json({ success: true }));

  await withServer(app, async port => {
    for (let i = 0; i < 100; i++) {
      const res = await request(port);
      assert.equal(res.status, 200);
    }

    const allowed = await request(port, "/", {
      headers: { Origin: allowedOrigin }
    });

    assert.equal(allowed.status, 429);
    assert.equal(allowed.headers["cache-control"], "no-store");
    assert.match(allowed.headers.vary, /Origin/i);

    assert.equal(
      allowed.headers["access-control-allow-origin"],
      allowedOrigin
    );

    assert.deepEqual(JSON.parse(allowed.body), {
      success: false,
      message: "Too many requests. Please try again later."
    });

    const denied = await request(port, "/", {
      headers: { Origin: "https://untrusted.example.com" }
    });

    assert.equal(denied.status, 429);

    assert.equal(
      denied.headers["access-control-allow-origin"],
      undefined
    );

    const noOrigin = await request(port);

    assert.equal(noOrigin.status, 429);

    assert.equal(
      noOrigin.headers["access-control-allow-origin"],
      undefined
    );
  });
});

test("RATE02 - Login blocks sixth failed attempt", async () => {
  const app = express();

  app.post("/", loginLimiter, (_req, res) => {
    res.status(401).json({ success: false });
  });

  await withServer(app, async port => {
    for (let i = 0; i < 5; i++) {
      const res = await request(port, "/", {
        method: "POST"
      });

      assert.equal(res.status, 401);
    }

    const blocked = await request(port, "/", {
      method: "POST"
    });

    assert.equal(blocked.status, 429);

    assert.match(
      JSON.parse(blocked.body).message,
      /Too many login attempts/
    );
  });
});

test("RATE03 - Registration blocks eleventh attempt", async () => {
  const app = express();

  app.post("/", registerLimiter, (_req, res) => {
    res.status(201).json({ success: true });
  });

  await withServer(app, async port => {
    for (let i = 0; i < 10; i++) {
      const res = await request(port, "/", {
        method: "POST"
      });

      assert.equal(res.status, 201);
    }

    const blocked = await request(port, "/", {
      method: "POST"
    });

    assert.equal(blocked.status, 429);

    assert.match(
      JSON.parse(blocked.body).message,
      /Too many registration attempts/
    );
  });
});

test("RATE04 - Password change blocks sixth attempt", async () => {
  const app = express();

  app.patch("/", passwordChangeLimiter, (_req, res) => {
    res.status(200).json({ success: true });
  });

  await withServer(app, async port => {
    for (let i = 0; i < 5; i++) {
      const res = await request(port, "/", {
        method: "PATCH"
      });

      assert.equal(res.status, 200);
    }

    const blocked = await request(port, "/", {
      method: "PATCH"
    });

    assert.equal(blocked.status, 429);

    assert.match(
      JSON.parse(blocked.body).message,
      /Too many password change attempts/
    );
  });
});