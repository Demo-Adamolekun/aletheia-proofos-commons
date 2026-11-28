// Minimal ambient declarations for the `pg` driver (node-postgres).
//
// The production dependency is `pg` (see package.json note in the v19 report:
// add `"pg": "8.16.3"` plus `@types/pg` for full types). This shim exists so the
// adapter compiles in environments where `pg` is not installed; it declares
// only the surface the adapter uses. When the real package (with its own
// types, or @types/pg) is installed, the real declarations take precedence
// over this ambient module only if this file is removed — keep this file in
// sync with the pg 8.x API actually used, and prefer installing @types/pg.

declare module "pg" {
  export interface QueryResult<T = Record<string, unknown>> {
    rows: T[];
    rowCount: number | null;
    command: string;
  }

  export interface PoolClient {
    query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
    release(): void;
  }

  export interface PoolConfig {
    connectionString?: string;
    host?: string;
    port?: number;
    user?: string;
    password?: string;
    database?: string;
    max?: number;
    connectionTimeoutMillis?: number;
    idleTimeoutMillis?: number;
    ssl?: boolean | Record<string, unknown>;
  }

  export class Pool {
    constructor(config?: PoolConfig);
    query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
    connect(): Promise<PoolClient>;
    end(): Promise<void>;
    readonly totalCount: number;
    readonly idleCount: number;
    on(event: "error", listener: (error: Error) => void): void;
  }

  export class Client {
    constructor(config?: PoolConfig);
    connect(): Promise<void>;
    query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
    end(): Promise<void>;
  }
}
