import { defineConfig } from "prisma/config";

const raw = process.env.APPROO_TEST_MIGRATION_URL;

if (!raw) {
  throw new Error("Test migration URL is required");
}

const url = new URL(raw);

if (
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
  url.pathname !== "/approo_test_db" ||
  url.username !== "postgres" ||
  (url.port || "5432") !== "5432"
) {
  throw new Error("Unsafe test migration target");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations"
  },
  datasource: {
    url: raw
  }
});
