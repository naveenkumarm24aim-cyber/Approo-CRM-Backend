import type { Server } from "node:http";

export function createGracefulShutdown(
  server: Server,
  disconnect: () => Promise<void>,
  timeoutMs = 25000
): () => Promise<void> {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0
  ) {
    throw new Error("Invalid shutdown timeout");
  }

  let pending: Promise<void> | undefined;

  async function shutdown(): Promise<void> {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new Error("Shutdown deadline exceeded"));
      }, timeoutMs);
    });

    const drain = async (): Promise<void> => {
      await new Promise<void>((resolve, reject) => {
        server.close(error => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });

      if (!expired) {
        await disconnect();
      }
    };

    try {
      await Promise.race([
        deadline,
        drain()
      ]);
    } catch (error) {
      server.closeAllConnections();
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  return () => {
    pending ??= shutdown();
    return pending;
  };
}