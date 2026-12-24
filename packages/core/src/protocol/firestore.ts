import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_BASE_URL,
  type FirestoreDatabaseId,
} from "../config/endpoints.ts";
import { FirestoreError, ValidationError } from "../errors/index.ts";
import type { SessionManager } from "../session/manager.ts";
import type { HttpTransport } from "../transport/types.ts";
import { parseLocketTimestamp } from "./protobuf.ts";

const SAFE_FIRESTORE_SEGMENT_RE = /^[A-Za-z0-9._:@+-]+$/;

/**
 * Validates a single Firestore document/collection identifier (e.g. `uid`, `conversationId`, `momentUid`)
 * to prevent path traversal (`..`, `/`) or URL query/fragment injection (`?`, `#`).
 */
export function assertSafeFirestoreId(value: string, label = "identifier"): string {
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("..") ||
    !SAFE_FIRESTORE_SEGMENT_RE.test(trimmed)
  ) {
    throw new ValidationError(`Invalid Firestore ${label}: contains disallowed path characters.`);
  }
  return trimmed;
}

/**
 * Validates and percent-encodes every segment of a Firestore resource path.
 */
export function encodeFirestorePath(rawPath: string): string {
  const trimmed = rawPath.replace(/^\/+|\/+$/g, "");
  if (!trimmed) return "";
  if (trimmed.includes("?") || trimmed.includes("#") || trimmed.includes("\\")) {
    throw new ValidationError("Invalid Firestore path: query/fragment delimiters are disallowed.");
  }
  const segments = trimmed.split("/");
  return segments
    .map((seg) => {
      if (!seg || seg === "." || seg === ".." || seg.includes("..")) {
        throw new ValidationError(`Invalid Firestore path segment "${seg}".`);
      }
      return encodeURIComponent(seg);
    })
    .join("/");
}

export interface FirestoreDocument {
  name: string;
  fields?: Record<string, unknown>;
  createTime?: string;
  updateTime?: string;
}

export interface DecodedFirestoreDocument {
  id: string;
  name: string;
  fields: Record<string, unknown>;
  createTime: string | undefined;
  updateTime: string | undefined;
}

export interface ListDocumentsOptions {
  pageSize?: number;
  pageToken?: string;
  orderBy?: string;
}

export interface ListDocumentsResult {
  documents: DecodedFirestoreDocument[];
  nextPageToken: string | undefined;
}

export interface RunQueryRow {
  document?: FirestoreDocument;
  readTime?: string;
}

/**
 * Decodes a single Firestore REST Typed Value into a plain JavaScript value.
 */
export function decodeFirestoreValue(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) {
    return raw;
  }
  const val = raw as Record<string, unknown>;

  if ("nullValue" in val) return null;
  if ("stringValue" in val) return String(val.stringValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) {
    const num = Number(val.integerValue);
    return Number.isSafeInteger(num) ? num : String(val.integerValue);
  }
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("timestampValue" in val) {
    const dt = parseLocketTimestamp(val.timestampValue);
    return dt ? dt.toISOString() : val.timestampValue;
  }
  if ("referenceValue" in val) return String(val.referenceValue);
  if ("bytesValue" in val) return String(val.bytesValue);
  if ("geoPointValue" in val) return val.geoPointValue;
  if ("arrayValue" in val) {
    const arr = val.arrayValue as { values?: unknown[] } | undefined;
    return Array.isArray(arr?.values) ? arr.values.map(decodeFirestoreValue) : [];
  }
  if ("mapValue" in val) {
    const map = val.mapValue as { fields?: Record<string, unknown> } | undefined;
    return decodeFirestoreFields(map?.fields ?? {});
  }
  return val;
}

/**
 * Decodes a Firestore `fields` map recursively into plain key-value records.
 */
export function decodeFirestoreFields(fields: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    result[key] = decodeFirestoreValue(value);
  }
  return result;
}

export function decodeDocument(doc: FirestoreDocument): DecodedFirestoreDocument {
  const segments = doc.name.split("/");
  const id = segments[segments.length - 1] ?? "";
  return {
    id,
    name: doc.name,
    fields: decodeFirestoreFields(doc.fields ?? {}),
    createTime: doc.createTime,
    updateTime: doc.updateTime,
  };
}

/**
 * Client for Cloud Firestore REST API supporting both `(default)` and named `locket` databases.
 */
export class FirestoreClient {
  private readonly transport: HttpTransport;
  private readonly session: SessionManager;

  constructor(transport: HttpTransport, session: SessionManager) {
    this.transport = transport;
    this.session = session;
  }

  public buildDocumentRoot(database: FirestoreDatabaseId): string {
    const encodedDb = encodeURIComponent(database);
    return `${FIRESTORE_BASE_URL}/projects/${FIREBASE_PROJECT_ID}/databases/${encodedDb}/documents`;
  }

  public async listDocuments(
    database: FirestoreDatabaseId,
    collectionPath: string,
    options: ListDocumentsOptions = {},
  ): Promise<ListDocumentsResult> {
    const cleanPath = encodeFirestorePath(collectionPath);
    if (!cleanPath) {
      throw new ValidationError("Firestore collectionPath must not be empty.");
    }
    const params = new URLSearchParams();
    if (options.pageSize !== undefined) {
      params.set("pageSize", String(options.pageSize));
    }
    if (options.pageToken) {
      params.set("pageToken", options.pageToken);
    }
    if (options.orderBy) {
      params.set("orderBy", options.orderBy);
    }
    const qs = params.toString();
    const url = `${this.buildDocumentRoot(database)}/${cleanPath}${qs ? `?${qs}` : ""}`;

    const data = await this.requestJson<{
      documents?: FirestoreDocument[];
      nextPageToken?: string;
    }>("GET", url);

    const docs = Array.isArray(data.documents) ? data.documents.map(decodeDocument) : [];
    return {
      documents: docs,
      nextPageToken: data.nextPageToken,
    };
  }

  public async getDocument(
    database: FirestoreDatabaseId,
    documentPath: string,
  ): Promise<DecodedFirestoreDocument | null> {
    const cleanPath = encodeFirestorePath(documentPath);
    if (!cleanPath) {
      throw new ValidationError("Firestore documentPath must not be empty.");
    }
    const url = `${this.buildDocumentRoot(database)}/${cleanPath}`;
    try {
      const doc = await this.requestJson<FirestoreDocument>("GET", url);
      return decodeDocument(doc);
    } catch (err) {
      if (err instanceof FirestoreError && err.statusCode === 404) {
        return null;
      }
      throw err;
    }
  }

  public async runQuery(
    database: FirestoreDatabaseId,
    parentPath: string,
    structuredQuery: Record<string, unknown>,
  ): Promise<DecodedFirestoreDocument[]> {
    const cleanParent = encodeFirestorePath(parentPath);
    const base = this.buildDocumentRoot(database);
    const url = cleanParent ? `${base}/${cleanParent}:runQuery` : `${base}:runQuery`;

    const rows = await this.requestJson<RunQueryRow[]>("POST", url, { structuredQuery });
    if (!Array.isArray(rows)) {
      return [];
    }

    // Firestore returns `{ readTime }` without `document` when 0 docs match.
    const docs: DecodedFirestoreDocument[] = [];
    for (const row of rows) {
      if (row.document) {
        docs.push(decodeDocument(row.document));
      }
    }
    return docs;
  }

  private async requestJson<T>(
    method: "GET" | "POST",
    url: string,
    body?: Record<string, unknown>,
    retriedAuth = false,
  ): Promise<T> {
    const token = await this.session.getValidIdToken(retriedAuth);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json; charset=utf-8";
    }

    const response = await this.transport.request({
      method,
      url,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    if (response.status === 401 && !retriedAuth) {
      return this.requestJson<T>(method, url, body, true);
    }

    let parsed: unknown;
    try {
      parsed = response.text ? response.json() : {};
    } catch {
      throw new FirestoreError(
        `Invalid JSON from Firestore (HTTP ${response.status})`,
        response.status,
        response.text.slice(0, 300),
      );
    }

    if (response.status >= 400) {
      const msg = extractFirestoreErrorMessage(parsed) ?? `Firestore HTTP ${response.status}`;
      throw new FirestoreError(msg, response.status, parsed);
    }

    return parsed as T;
  }
}

function extractFirestoreErrorMessage(payload: unknown): string | null {
  const errObj = Array.isArray(payload)
    ? (payload[0] as { error?: unknown } | undefined)?.error
    : (payload as { error?: unknown } | null)?.error;

  if (typeof errObj === "object" && errObj !== null) {
    const rec = errObj as { status?: unknown; message?: unknown };
    const status = typeof rec.status === "string" ? rec.status : "";
    const message = typeof rec.message === "string" ? rec.message : "";
    if (status && message) return `${status}: ${message}`;
    if (message) return message;
  }
  return null;
}
