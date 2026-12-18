import { env } from "./env.js";
import { JWT_MINIMUM_BYTES } from "./env.js";

const secret = env.JWT_SECRET;

if (
  !secret ||
  secret.includes("\0") ||
  secret.includes("\r") ||
  secret.includes("\n") ||
  Buffer.byteLength(secret, "utf8") < JWT_MINIMUM_BYTES
) {
  throw new Error("Valid JWT_SECRET is required");
}

export const authConfig = {
  jwtSecret: secret,
  jwtExpiresIn: 3600,
  saltRounds: 12
};
