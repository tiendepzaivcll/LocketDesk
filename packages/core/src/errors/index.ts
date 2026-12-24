export type LocketErrorCode =
  | "CONFIG_ERROR"
  | "AUTH_ERROR"
  | "API_ERROR"
  | "NETWORK_ERROR"
  | "FIRESTORE_ERROR"
  | "SESSION_ERROR"
  | "VALIDATION_ERROR";

export interface LocketErrorOptions {
  code: LocketErrorCode;
  statusCode?: number;
  details?: unknown;
  cause?: unknown;
}

/**
 * Base error class for all SDK failures with structured error codes and optional HTTP status.
 */
export class LocketError extends Error {
  public readonly code: LocketErrorCode;
  public readonly statusCode: number | undefined;
  public readonly details: unknown;

  constructor(message: string, options: LocketErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.details = options.details;
  }
}

export class ConfigError extends LocketError {
  constructor(message: string, details?: unknown) {
    super(message, { code: "CONFIG_ERROR", details });
  }
}

export class AuthError extends LocketError {
  constructor(message: string, statusCode?: number, details?: unknown, cause?: unknown) {
    super(message, {
      code: "AUTH_ERROR",
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(details !== undefined ? { details } : {}),
      ...(cause !== undefined ? { cause } : {}),
    });
  }
}

export class ApiError extends LocketError {
  constructor(message: string, statusCode?: number, details?: unknown, cause?: unknown) {
    super(message, {
      code: "API_ERROR",
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(details !== undefined ? { details } : {}),
      ...(cause !== undefined ? { cause } : {}),
    });
  }
}

export class NetworkError extends LocketError {
  constructor(message: string, statusCode?: number, details?: unknown, cause?: unknown) {
    super(message, {
      code: "NETWORK_ERROR",
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(details !== undefined ? { details } : {}),
      ...(cause !== undefined ? { cause } : {}),
    });
  }
}

export class FirestoreError extends LocketError {
  constructor(message: string, statusCode?: number, details?: unknown, cause?: unknown) {
    super(message, {
      code: "FIRESTORE_ERROR",
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(details !== undefined ? { details } : {}),
      ...(cause !== undefined ? { cause } : {}),
    });
  }
}

export class SessionError extends LocketError {
  constructor(message: string, details?: unknown, cause?: unknown) {
    super(message, {
      code: "SESSION_ERROR",
      ...(details !== undefined ? { details } : {}),
      ...(cause !== undefined ? { cause } : {}),
    });
  }
}

export class ValidationError extends LocketError {
  constructor(message: string, details?: unknown, cause?: unknown) {
    super(message, {
      code: "VALIDATION_ERROR",
      ...(details !== undefined ? { details } : {}),
      ...(cause !== undefined ? { cause } : {}),
    });
  }
}
