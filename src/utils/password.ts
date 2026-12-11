import bcrypt from "bcryptjs";
import { authConfig } from "../config/auth.js";

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_BYTES = 72;

export async function hashPassword(password: string) {
  if (
    typeof password !== "string" ||
    password.length < MIN_PASSWORD_LENGTH ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    throw new Error(
      "Password does not meet security requirements"
    );
  }

  return bcrypt.hash(
    password,
    authConfig.saltRounds
  );
}

export async function comparePassword(
  password: string,
  hashedPassword: string
) {
  if (
    typeof password !== "string" ||
    password.length === 0 ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    return false;
  }

  return bcrypt.compare(
    password,
    hashedPassword
  );
}