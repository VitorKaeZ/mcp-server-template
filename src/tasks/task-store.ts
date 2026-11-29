import type { CallToolResult } from "@modelcontextprotocol/server";

/** Lifecycle states defined by the Tasks extension (SEP-2663) for 2026-07-28. */
export type TaskStatus = "working" | "input_required" | "completed" | "failed" | "cancelled";

const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set(["completed", "failed", "cancelled"]);

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

/** JSON-RPC error carried by a `failed` task. */
export interface TaskError {
  code: number;
  message: string;
}

export interface TaskRecord {
  readonly taskId: string;
  /** Who created the task. Every lookup is scoped to it (task ids are bearer tokens). */
  readonly ownerId: string;
  status: TaskStatus;
  statusMessage?: string;
  readonly createdAt: string;
  lastUpdatedAt: string;
  readonly ttlMs: number;
  readonly pollIntervalMs: number;
  result?: CallToolResult;
  error?: TaskError;
}

/** The terminal outcome a task settles into. */
export type TaskSettlement = Pick<TaskRecord, "status"> &
  Partial<Pick<TaskRecord, "statusMessage" | "result" | "error">>;

/**
 * Persistence port for tasks.
 *
 * The protocol is stateless and HTTP builds a server per request, so task state
 * cannot live on a server instance. The in-memory implementation below is enough
 * for one process; for several replicas implement this interface over Redis or a
 * database (Dependency Inversion: the runner only knows the port).
 */
export interface TaskStore {
  insert(record: TaskRecord): Promise<void>;
  /** The task, or `undefined` when unknown or past its ttl. */
  find(taskId: string): Promise<TaskRecord | undefined>;
  /** Apply a terminal outcome unless the task already reached one. Returns whether it applied. */
  settle(taskId: string, settlement: TaskSettlement): Promise<boolean>;
  /** Tasks still running (not terminal, not expired). */
  countActive(): Promise<number>;
}

/** Single-process store. Expired tasks are purged lazily on access. */
export class InMemoryTaskStore implements TaskStore {
  private readonly records = new Map<string, TaskRecord>();

  async insert(record: TaskRecord): Promise<void> {
    this.purgeExpired();
    this.records.set(record.taskId, { ...record });
  }

  async find(taskId: string): Promise<TaskRecord | undefined> {
    this.purgeExpired();
    const record = this.records.get(taskId);
    return record ? { ...record } : undefined;
  }

  async settle(taskId: string, settlement: TaskSettlement): Promise<boolean> {
    const record = this.records.get(taskId);
    if (!record || isTerminal(record.status)) return false;

    Object.assign(record, settlement, { lastUpdatedAt: new Date().toISOString() });
    return true;
  }

  async countActive(): Promise<number> {
    this.purgeExpired();
    let active = 0;
    for (const record of this.records.values()) {
      if (!isTerminal(record.status)) active += 1;
    }
    return active;
  }

  private purgeExpired(): void {
    const now = Date.now();
    for (const [taskId, record] of this.records) {
      if (Date.parse(record.createdAt) + record.ttlMs <= now) this.records.delete(taskId);
    }
  }
}
