
import { env } from "./env.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const connectionString = env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing");
}

const adapter = new PrismaPg({
  connectionString,
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 15000,
  lock_timeout: 3000,
  idle_in_transaction_session_timeout: 30000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
  application_name: "approo-api"
});

export const prisma = new PrismaClient({
  adapter
});
