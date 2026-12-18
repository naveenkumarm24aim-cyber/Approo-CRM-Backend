import "dotenv/config";
import { resolveSecretSource } from "./secret-reader.js";

export const JWT_MINIMUM_BYTES = 32;

export interface EnvironmentConfig {
  readonly DATABASE_URL: string;
  readonly JWT_SECRET: string;
  readonly NODE_ENV: "development" | "test" | "production";
  readonly PORT: number;
  readonly CORS_ALLOWED_ORIGINS: readonly string[];
}

export function parseEnvironment(
  source: NodeJS.ProcessEnv
): EnvironmentConfig {
  let databaseUrl = "";
  let jwtSecret = "";
  const nodeEnv = source.NODE_ENV ?? "";
  const rawPort = source.PORT ?? "";

  const errors: string[] = [];

  let validDatabaseUrl = false;

  try {
    databaseUrl =
      resolveSecretSource(
        source,
        "DATABASE_URL",
        "DATABASE_URL_FILE"
      ) ?? "";
  } catch (error) {
    errors.push(
      error instanceof Error
        ? error.message
        : "Invalid DATABASE_URL configuration"
    );
  }

  try {
    jwtSecret =
      resolveSecretSource(
        source,
        "JWT_SECRET",
        "JWT_SECRET_FILE"
      ) ?? "";
  } catch (error) {
    errors.push(
      error instanceof Error
        ? error.message
        : "Invalid JWT_SECRET configuration"
    );
  }

  try {
    const url = new URL(databaseUrl);

    validDatabaseUrl =
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      Boolean(url.hostname) &&
      Boolean(url.pathname.slice(1)) &&
      databaseUrl === databaseUrl.trim();
  } catch {
    validDatabaseUrl = false;
  }

  if (!validDatabaseUrl) {
    errors.push("DATABASE_URL must be a valid PostgreSQL URL");
  }

  if (
    !jwtSecret.trim() ||
    jwtSecret.includes("\0") ||
    jwtSecret.includes("\r") ||
    jwtSecret.includes("\n") ||
    Buffer.byteLength(jwtSecret, "utf8") < JWT_MINIMUM_BYTES
  ) {
    errors.push("JWT_SECRET must contain at least 32 bytes");
  }

  if (
    nodeEnv !== "development" &&
    nodeEnv !== "test" &&
    nodeEnv !== "production"
  ) {
    errors.push("NODE_ENV must be development, test or production");
  }

  const port = Number(rawPort);

  if (
    !/^[0-9]+$/.test(rawPort) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    errors.push("PORT must be an integer between 1 and 65535");
  }

  const developmentOrigins = [
    "http://localhost:3000",
    "http://localhost:5173",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173"
  ];

  const rawOrigins = source.CORS_ALLOWED_ORIGINS;

  const configuredOrigins =
    rawOrigins === undefined
      ? nodeEnv === "development"
        ? developmentOrigins
        : []
      : rawOrigins.trim() === ""
        ? []
        : rawOrigins.split(",").map(value => value.trim());

  const allowedOrigins: string[] = [];

  let invalidOrigin = false;

  for (const origin of configuredOrigins) {
    try {
      const url = new URL(origin);

      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.origin !== origin ||
        (
          nodeEnv === "production" &&
          url.protocol !== "https:"
        )
      ) {
        invalidOrigin = true;
        continue;
      }

      if (!allowedOrigins.includes(origin)) {
        allowedOrigins.push(origin);
      }
    } catch {
      invalidOrigin = true;
    }
  }

  if (invalidOrigin) {
    errors.push(
      "CORS_ALLOWED_ORIGINS must contain valid exact origins; production requires HTTPS"
    );
  }

  if (errors.length > 0) {
    throw new Error(
      "Invalid environment configuration: " +
      errors.join("; ")
    );
  }

  return Object.freeze({
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
    NODE_ENV: nodeEnv as EnvironmentConfig["NODE_ENV"],
    PORT: port,
    CORS_ALLOWED_ORIGINS: Object.freeze(allowedOrigins)
  });
}

export const env = parseEnvironment(process.env);