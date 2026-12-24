import fs from "node:fs/promises";
import path from "node:path";
import { SessionError, ValidationError } from "../errors/index.ts";
import { type SessionData, SessionDataSchema, type SessionStore } from "./types.ts";

/**
 * Atomic JSON file session store for Phase 1 CLI verification.
 */
export class FileSessionStore implements SessionStore {
  public readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  public async load(): Promise<SessionData | null> {
    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, "utf8");
    } catch (err) {
      if (isNodeError(err) && err.code === "ENOENT") {
        return null;
      }
      throw new SessionError(`Failed to read session file at ${this.filePath}`, undefined, err);
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch (err) {
      throw new ValidationError(`Corrupted session JSON at ${this.filePath}`, undefined, err);
    }

    const result = SessionDataSchema.safeParse(parsedJson);
    if (!result.success) {
      throw new ValidationError(
        `Invalid session schema in ${this.filePath}`,
        result.error.flatten(),
      );
    }
    const d = result.data;
    return {
      uid: d.uid,
      email: d.email,
      ...(d.phone !== undefined ? { phone: d.phone } : {}),
      idToken: d.idToken,
      refreshToken: d.refreshToken,
      expiresAtMs: d.expiresAtMs,
      device: d.device,
    };
  }

  public async save(data: SessionData): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const serialized = `${JSON.stringify(data, null, 2)}\n`;

    try {
      await fs.writeFile(tmpPath, serialized, { encoding: "utf8", mode: 0o600 });
      await fs.rename(tmpPath, this.filePath);
      await fs.chmod(this.filePath, 0o600).catch(() => {
        // Windows ACL may ignore POSIX mode bits; safe to ignore.
      });
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw new SessionError(`Failed to persist session file at ${this.filePath}`, undefined, err);
    }
  }

  public async clear(): Promise<void> {
    try {
      await fs.unlink(this.filePath);
    } catch (err) {
      if (isNodeError(err) && err.code === "ENOENT") {
        return;
      }
      throw new SessionError(`Failed to delete session file at ${this.filePath}`, undefined, err);
    }
  }
}

function isNodeError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && "code" in err;
}
