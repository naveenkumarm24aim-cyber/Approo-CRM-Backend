import { env } from "./env.js";

const secret = env.JWT_SECRET;

if (!secret || secret.length < 32) {
  throw new Error("Valid JWT_SECRET is required");
}

export const authConfig = {
  jwtSecret: secret,
  jwtExpiresIn: 3600,
  saltRounds: 12
};
