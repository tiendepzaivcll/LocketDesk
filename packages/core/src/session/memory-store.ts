import type { SessionData, SessionStore } from "./types.ts";

/**
 * Ephemeral in-memory session store for tests and headless scripts.
 */
export class MemorySessionStore implements SessionStore {
  private data: SessionData | null = null;

  constructor(initial?: SessionData | null) {
    this.data = initial ?? null;
  }

  public async load(): Promise<SessionData | null> {
    return this.data;
  }

  public async save(data: SessionData): Promise<void> {
    this.data = data;
  }

  public async clear(): Promise<void> {
    this.data = null;
  }
}
