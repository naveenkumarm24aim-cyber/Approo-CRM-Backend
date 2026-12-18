import fs from "node:fs";
import { TextDecoder } from "node:util";

export const MAX_SECRET_FILE_BYTES = 16 * 1024;

export function readSecretFile(
  variableName: "DATABASE_URL_FILE" | "JWT_SECRET_FILE",
  filePath: string
): string {
  const invalid = `Invalid ${variableName} secret file configuration`;

  if (!filePath || filePath.trim() === "") {
    throw new Error(invalid);
  }

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(filePath);
  } catch {
    throw new Error(invalid);
  }

  if (!stat.isFile()) {
    throw new Error(invalid);
  }

  if (stat.size > MAX_SECRET_FILE_BYTES) {
    throw new Error(invalid);
  }

  let descriptor: number;
  try {
    const noFollow = typeof fs.constants.O_NOFOLLOW === "number"
      ? fs.constants.O_NOFOLLOW
      : 0;
    descriptor = fs.openSync(
      filePath,
      fs.constants.O_RDONLY | noFollow
    );
  } catch {
    throw new Error(invalid);
  }

  try {
    const openedStat = fs.fstatSync(descriptor);

    if (!openedStat.isFile() || openedStat.size > MAX_SECRET_FILE_BYTES) {
      throw new Error(invalid);
    }

    const buffer = Buffer.alloc(MAX_SECRET_FILE_BYTES + 1);
    let bytesRead = 0;

    try {
      while (bytesRead < buffer.length) {
        const count = fs.readSync(
          descriptor,
          buffer,
          bytesRead,
          buffer.length - bytesRead,
          bytesRead
        );

        if (count === 0) {
          break;
        }

        bytesRead += count;
      }
    } catch {
      throw new Error(invalid);
    }

    if (bytesRead > MAX_SECRET_FILE_BYTES) {
      throw new Error(invalid);
    }

    const bytes = buffer.subarray(0, bytesRead);

    if (bytes.includes(0)) {
      throw new Error(invalid);
    }

    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error(invalid);
    }

    if (text.endsWith("\r\n")) {
      text = text.slice(0, -2);
    } else if (text.endsWith("\n")) {
      text = text.slice(0, -1);
    }

    if (text.length === 0 || text.trim().length === 0) {
      throw new Error(invalid);
    }

    if (text.includes("\r") || text.includes("\n")) {
      throw new Error(invalid);
    }

    return text;
  } finally {
    fs.closeSync(descriptor);
  }
}

export function resolveSecretSource(
  source: NodeJS.ProcessEnv,
  directName: "DATABASE_URL" | "JWT_SECRET",
  fileName: "DATABASE_URL_FILE" | "JWT_SECRET_FILE"
): string | undefined {
  const direct = source[directName];
  const file = source[fileName];

  if (direct !== undefined && file !== undefined) {
    throw new Error(
      `Conflicting ${directName} and ${fileName} configuration`
    );
  }

  if (file !== undefined) {
    return readSecretFile(fileName, file);
  }

  return direct;
}
