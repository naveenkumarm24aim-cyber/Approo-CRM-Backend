import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL =
  "postgresql://unit_test:unit_test@127.0.0.1:1/approo_unit_test";
process.env.CORS_ALLOWED_ORIGINS = "";

const { parseEnvironment } =
  await import("../../src/config/env.ts");
const { errorHandler } =
  await import("../../src/middlewares/error.middleware.ts");

function validEnvironment(overrides = {}) {
  return {
    DATABASE_URL: "postgresql://user:pass@localhost:5432/approo",
    JWT_SECRET: "s".repeat(32),
    NODE_ENV: "test",
    PORT: "3000",
    CORS_ALLOWED_ORIGINS: "",
    ...overrides
  };
}

function withTemporarySecretDirectory(run) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "approo-secret-")
  );
  try {
    return run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function writeTemporarySecret(directory, name, contents) {
  const filePath = path.join(directory, name);
  fs.writeFileSync(filePath, contents);
  return filePath;
}

test("ENV01 - valid configuration normalizes and freezes origins", () => {
  const config = parseEnvironment(validEnvironment({
    CORS_ALLOWED_ORIGINS:
      "https://app.example.com, https://app.example.com"
  }));

  assert.equal(config.PORT, 3000);
  assert.deepEqual(config.CORS_ALLOWED_ORIGINS, [
    "https://app.example.com"
  ]);
  assert.ok(Object.isFrozen(config));
  assert.ok(Object.isFrozen(config.CORS_ALLOWED_ORIGINS));
});

test("ENV02 - development defaults and empty origins are distinct", () => {
  const defaults = parseEnvironment(validEnvironment({
    NODE_ENV: "development",
    CORS_ALLOWED_ORIGINS: undefined
  }));
  const explicitlyEmpty = parseEnvironment(validEnvironment({
    NODE_ENV: "development",
    CORS_ALLOWED_ORIGINS: ""
  }));

  assert.equal(defaults.CORS_ALLOWED_ORIGINS.length, 4);
  assert.deepEqual(explicitlyEmpty.CORS_ALLOWED_ORIGINS, []);
});

test("ENV03 - invalid URL, secret, mode, and port are rejected", () => {
  const cases = [
    [{ DATABASE_URL: "not-a-url" }, /DATABASE_URL/],
    [{ DATABASE_URL: "https://user:pass@example.com/db" }, /DATABASE_URL/],
    [{ DATABASE_URL: " postgresql://u:p@localhost/db" }, /DATABASE_URL/],
    [{ JWT_SECRET: "short" }, /JWT_SECRET/],
    [{ NODE_ENV: "staging" }, /NODE_ENV/],
    [{ PORT: "0" }, /PORT/],
    [{ PORT: "65536" }, /PORT/],
    [{ PORT: "3.5" }, /PORT/],
    [{ PORT: " 3000" }, /PORT/]
  ];

  for (const [overrides, expected] of cases) {
    assert.throws(
      () => parseEnvironment(validEnvironment(overrides)),
      expected
    );
  }
});

test("ENV04 - invalid and insecure production origins are rejected", () => {
  for (const origin of [
    "not-an-origin",
    "https://example.com/path",
    "ftp://example.com",
    "http://example.com"
  ]) {
    assert.throws(
      () => parseEnvironment(validEnvironment({
        NODE_ENV: "production",
        CORS_ALLOWED_ORIGINS: origin
      })),
      /CORS_ALLOWED_ORIGINS/
    );
  }
});

test("ENV05 - database and JWT secrets can be loaded from regular files", () => {
  withTemporarySecretDirectory(directory => {
    const databaseFile = writeTemporarySecret(
      directory,
      "database.url",
      "postgresql://file-user:file-pass@localhost:5432/approo\n"
    );
    const jwtFile = writeTemporarySecret(
      directory,
      "jwt.secret",
      randomBytes(32).toString("hex") + "\r\n"
    );

    const config = parseEnvironment(validEnvironment({
      DATABASE_URL: undefined,
      JWT_SECRET: undefined,
      DATABASE_URL_FILE: databaseFile,
      JWT_SECRET_FILE: jwtFile
    }));

    assert.equal(
      config.DATABASE_URL,
      "postgresql://file-user:file-pass@localhost:5432/approo"
    );
    assert.equal(
      Buffer.byteLength(config.JWT_SECRET, "utf8"),
      64
    );
  });
});

test("ENV06 - direct and file secret sources conflict safely", () => {
  withTemporarySecretDirectory(directory => {
    const databaseFile = writeTemporarySecret(
      directory,
      "database.url",
      "postgresql://file-user:file-pass@localhost:5432/approo"
    );

    assert.throws(
      () => parseEnvironment(validEnvironment({
        DATABASE_URL_FILE: databaseFile
      })),
      /Conflicting DATABASE_URL and DATABASE_URL_FILE/
    );

    const jwtFile = writeTemporarySecret(
      directory,
      "jwt.secret",
      randomBytes(32).toString("hex")
    );

    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET_FILE: jwtFile
      })),
      /Conflicting JWT_SECRET and JWT_SECRET_FILE/
    );
  });
});

test("ENV07 - missing, unreadable, empty and invalid file types are rejected", () => {
  withTemporarySecretDirectory(directory => {
    const missing = path.join(directory, "missing.secret");
    assert.throws(
      () => parseEnvironment(validEnvironment({
        DATABASE_URL: undefined,
        DATABASE_URL_FILE: missing
      })),
      /Invalid DATABASE_URL_FILE secret file configuration/
    );

    const unreadable = writeTemporarySecret(
      directory,
      "unreadable.secret",
      "synthetic"
    );
    fs.unlinkSync(unreadable);
    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: unreadable
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );

    const empty = writeTemporarySecret(directory, "empty.secret", "");
    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: empty
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );

    const directoryPath = path.join(directory, "secret-directory");
    fs.mkdirSync(directoryPath);
    assert.throws(
      () => parseEnvironment(validEnvironment({
        DATABASE_URL: undefined,
        DATABASE_URL_FILE: directoryPath
      })),
      /Invalid DATABASE_URL_FILE secret file configuration/
    );
  });
});

test("ENV08 - oversized, invalid UTF-8, NUL and multiline files are rejected", () => {
  withTemporarySecretDirectory(directory => {
    const oversized = writeTemporarySecret(
      directory,
      "oversized.secret",
      "x".repeat(16 * 1024 + 1)
    );
    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: oversized
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );

    const invalidUtf8 = path.join(directory, "invalid-utf8.secret");
    fs.writeFileSync(invalidUtf8, Buffer.from([0xc3, 0x28]));
    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: invalidUtf8
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );

    const nul = writeTemporarySecret(directory, "nul.secret", "a".repeat(31) + "\0");
    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: nul
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );

    for (const contents of [
      "first line\nsecond line",
      "first line\r\nsecond line",
      "first line\rsecond line"
    ]) {
      const multiline = writeTemporarySecret(
        directory,
        "multiline.secret",
        contents
      );
      assert.throws(
        () => parseEnvironment(validEnvironment({
          JWT_SECRET: undefined,
          JWT_SECRET_FILE: multiline
        })),
        /Invalid JWT_SECRET_FILE secret file configuration/
      );
    }
  });
});

test("ENV09 - terminal LF and CRLF are accepted without changing secret bytes", () => {
  withTemporarySecretDirectory(directory => {
    const secret = randomBytes(32).toString("hex");

    for (const suffix of ["\n", "\r\n", ""]) {
      const jwtFile = writeTemporarySecret(
        directory,
        "jwt-" + suffix.length + ".secret",
        secret + suffix
      );
      const config = parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: jwtFile
      }));
      assert.equal(config.JWT_SECRET, secret);
    }
  });
});

test("ENV10 - direct and file JWT secrets use a 32-byte minimum", () => {
  assert.throws(
    () => parseEnvironment(validEnvironment({
      JWT_SECRET: "é".repeat(15)
    })),
    /JWT_SECRET/
  );

  withTemporarySecretDirectory(directory => {
    const jwtFile = writeTemporarySecret(directory, "short.secret", "é".repeat(15));
    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: jwtFile
      })),
      /JWT_SECRET/
    );
  });
});

test("ENV11 - secret configuration errors remain redacted", () => {
  withTemporarySecretDirectory(directory => {
    const secret = randomBytes(32).toString("hex");
    const jwtFile = writeTemporarySecret(directory, "redaction.secret", secret);

    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: "direct-secret-value",
        JWT_SECRET_FILE: jwtFile
      })),
      error => {
        const message = String(error?.message);
        assert.match(message, /Conflicting JWT_SECRET/);
        assert.equal(message.includes("direct-secret-value"), false);
        assert.equal(message.includes(secret), false);
        assert.equal(message.includes(directory), false);
        return true;
      }
    );
  });
});

function responseHarness(headersSent = false) {
  const calls = { headers: {}, status: undefined, body: undefined, destroyed: false };
  return {
    calls,
    res: {
      headersSent,
      setHeader(name, value) { calls.headers[name] = value; },
      status(value) { calls.status = value; return this; },
      json(value) { calls.body = value; return this; },
      destroy() { calls.destroyed = true; }
    }
  };
}

test("ERR01 - request parsing errors map to safe client responses", () => {
  const cases = [
    [{ type: "entity.parse.failed", status: 400 }, 400, "Malformed JSON request"],
    [{ type: "entity.too.large", status: 413 }, 413, "Request body too large"],
    [{ type: "encoding.unsupported", status: 415 }, 415, "Unsupported request encoding"],
    [{ type: "charset.unsupported", status: 415 }, 415, "Unsupported request encoding"],
    [{ type: "request.aborted", status: 400 }, 400, "Invalid request body"],
    [{ type: "request.size.invalid", status: 400 }, 400, "Invalid request body"]
  ];

  for (const [error, status, message] of cases) {
    const { res, calls } = responseHarness();
    errorHandler(error, {}, res, () => {});
    assert.equal(calls.status, status);
    assert.deepEqual(calls.body, { success: false, message });
    assert.equal(calls.headers["Cache-Control"], "no-store");
  }
});

test("ERR02 - unknown errors hide details and log a safe event", () => {
  const originalError = console.error;
  const logged = [];
  try {
    console.error = (...args) => logged.push(args);
    for (const error of [new Error("secret database detail"), "primitive failure"]) {
      const { res, calls } = responseHarness();
      errorHandler(error, {}, res, () => {});
      assert.equal(calls.status, 500);
      assert.deepEqual(calls.body, {
        success: false,
        message: "Internal server error"
      });
      assert.equal(JSON.stringify(calls.body).includes("secret"), false);
    }
  } finally {
    console.error = originalError;
  }

  assert.equal(logged.length, 2);
  assert.equal(JSON.parse(logged[0][0]).event, "UNHANDLED_REQUEST_ERROR");
});

test("ERR03 - errors after headers are sent destroy the response", () => {
  const { res, calls } = responseHarness(true);
  const originalError = console.error;
  const logged = [];
  try {
    console.error = (...args) => logged.push(args);
    errorHandler("late failure", {}, res, () => {});
  } finally {
    console.error = originalError;
  }

  assert.equal(calls.destroyed, true);
  assert.equal(calls.body, undefined);
  assert.equal(logged.length, 1);
});


test("ENV12 - symbolic link secret files are rejected", t => {
  withTemporarySecretDirectory(directory => {
    const target = writeTemporarySecret(
      directory,
      "target.secret",
      randomBytes(32).toString("hex")
    );

    const link = path.join(directory, "linked.secret");

    try {
      fs.symlinkSync(target, link, "file");
    } catch (error) {
      if (["EPERM", "EACCES", "ENOSYS"].includes(error.code)) {
        const originalLstat = fs.lstatSync.bind(fs);

        t.mock.method(fs, "lstatSync", (file, ...args) => {
          if (file === link) {
            return {
              isFile: () => false,
              isSymbolicLink: () => true
            };
          }

          return originalLstat(file, ...args);
        });

        assert.throws(
          () => parseEnvironment(validEnvironment({
            JWT_SECRET: undefined,
            JWT_SECRET_FILE: link
          })),
          /Invalid JWT_SECRET_FILE secret file configuration/
        );

        return;
      }
      throw error;
    }

    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: link
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );
  });
});

test("ENV13 - permission-denied secret reads fail safely", t => {
  withTemporarySecretDirectory(directory => {
    const secretFile = writeTemporarySecret(
      directory,
      "restricted.secret",
      randomBytes(32).toString("hex")
    );

    t.mock.method(fs, "openSync", () => {
      const error = new Error("Synthetic permission denial");
      error.code = "EACCES";
      throw error;
    });

    assert.throws(
      () => parseEnvironment(validEnvironment({
        JWT_SECRET: undefined,
        JWT_SECRET_FILE: secretFile
      })),
      /Invalid JWT_SECRET_FILE secret file configuration/
    );
  });
});

test("ENV14 - partial file reads preserve complete secret", t => {
  withTemporarySecretDirectory(directory => {
    const secret = randomBytes(32).toString("hex");
    const secretFile = writeTemporarySecret(
      directory,
      "partial.secret",
      secret
    );

    const originalRead = fs.readSync.bind(fs);

    t.mock.method(fs, "readSync",
      (fd, buffer, offset, length, position) =>
        originalRead(
          fd,
          buffer,
          offset,
          Math.min(length, 7),
          position
        )
    );

    const config = parseEnvironment(validEnvironment({
      JWT_SECRET: undefined,
      JWT_SECRET_FILE: secretFile
    }));

    assert.equal(config.JWT_SECRET, secret);
  });
});
