import { once } from "node:events";

import { env } from "./config/env.js";
import app from "./app.js";
import { prisma } from "./config/database.js";

import { logEvent } from "./utils/logger.js";
import {
  createGracefulShutdown
} from "./utils/gracefulShutdown.js";

const PORT = env.PORT;

async function startServer(): Promise<void> {
  try {
    await prisma.$connect();

    console.log("========================================");
    console.log("          APPROO BACKEND API");
    console.log("========================================");

    logEvent("DATABASE_CONNECTED");

    const server = app.listen(PORT);

    await once(server, "listening");

    const shutdown = createGracefulShutdown(
      server,
      () => prisma.$disconnect(),
      25000
    );

    let stopping = false;
    let runtimeFailure = false;

    async function stop(failed = false): Promise<void> {
      runtimeFailure ||= failed;

      if (stopping) {
        return;
      }

      stopping = true;

      logEvent("SERVER_SHUTDOWN_STARTED");

      try {
        await shutdown();

        logEvent("SERVER_SHUTDOWN_COMPLETED");

        process.exitCode = runtimeFailure ? 1 : 0;
      } catch {
        logEvent("SERVER_SHUTDOWN_FAILED");
        process.exit(1);
      }
    }

    process.on("SIGINT", () => {
      void stop();
    });

    process.on("SIGTERM", () => {
      void stop();
    });

    server.on("error", () => {
      void stop(true);
    });

    console.log(`Server running on port ${PORT}`);
    console.log(`Environment: ${env.NODE_ENV}`);
    console.log(`API URL: http://localhost:${PORT}`);
    console.log("========================================");

  } catch {
    logEvent("SERVER_STARTUP_FAILED");

    try {
      await prisma.$disconnect();
    } catch {
      // Do not expose database error details.
    }

    process.exit(1);
  }
}

void startServer();