import { randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { Logger } from "../core/logger.js";
import { ToolError, toErrorMessage } from "../utils/errors.js";
import type { TaskRecord, TaskSettlement, TaskStore } from "./task-store.js";

/** JSON-RPC internal error, used for failed tasks. */
const INTERNAL_ERROR = -32603;

export interface TaskRunnerOptions {
  /** How long a task lives, from creation. Work still running then is aborted. */
  ttlMs: number;
  /** Suggested polling cadence for `tasks/get`. */
  pollIntervalMs: number;
  /** Ceiling on concurrently running tasks, so callers cannot exhaust the process. */
  maxActive: number;
  logger?: Logger;
}

/** What `tasks/get` shows: the task without its owner. */
export type TaskView = Omit<TaskRecord, "ownerId">;

/** The `tools/call` result that hands a task back (`CreateTaskResult`, flat on the wire). */
export type TaskCreatedResult = TaskView & { resultType: "task" };

export type TaskWork = (signal: AbortSignal) => Promise<CallToolResult>;

export class TaskCapacityError extends ToolError {
  constructor() {
    super("Too many tasks are running; try again shortly.", "TASK_CAPACITY");
    this.name = "TaskCapacityError";
  }
}

/**
 * Runs tool work in the background and tracks it as a task.
 *
 * Separate from the store on purpose (Single Responsibility): the store persists
 * state that may live elsewhere, while abort controllers and timers only make
 * sense inside this process. Cancellation is cooperative, as the extension
 * requires: the work receives an AbortSignal and a late result is discarded.
 */
export class TaskRunner {
  private readonly controllers = new Map<string, AbortController>();

  constructor(
    private readonly store: TaskStore,
    private readonly options: TaskRunnerOptions,
  ) {}

  async start(ownerId: string, work: TaskWork): Promise<TaskCreatedResult> {
    if ((await this.store.countActive()) >= this.options.maxActive) {
      throw new TaskCapacityError();
    }

    const now = new Date().toISOString();
    const record: TaskRecord = {
      // 122 random bits: task ids double as bearer tokens and must not be guessable.
      taskId: randomUUID(),
      ownerId,
      status: "working",
      createdAt: now,
      lastUpdatedAt: now,
      ttlMs: this.options.ttlMs,
      pollIntervalMs: this.options.pollIntervalMs,
    };

    // Durable before we answer: tasks/get must resolve as soon as the client has the id.
    await this.store.insert(record);

    const controller = new AbortController();
    this.controllers.set(record.taskId, controller);
    void this.execute(record.taskId, work, controller);

    return { resultType: "task", ...toView(record) };
  }

  async get(taskId: string, ownerId: string): Promise<TaskView | undefined> {
    const record = await this.store.find(taskId);
    // Another principal's task is reported exactly like an unknown one.
    return record && record.ownerId === ownerId ? toView(record) : undefined;
  }

  async cancel(taskId: string, ownerId: string): Promise<boolean> {
    const record = await this.store.find(taskId);
    if (!record || record.ownerId !== ownerId) return false;

    await this.store.settle(taskId, {
      status: "cancelled",
      statusMessage: "Cancelled by the client.",
    });
    this.controllers.get(taskId)?.abort();
    return true;
  }

  private async execute(
    taskId: string,
    work: TaskWork,
    controller: AbortController,
  ): Promise<void> {
    const deadline = setTimeout(() => {
      controller.abort();
      void this.store.settle(taskId, {
        status: "failed",
        statusMessage: "The task ran past its time limit.",
        error: { code: INTERNAL_ERROR, message: "Task timed out" },
      });
    }, this.options.ttlMs);
    deadline.unref?.();

    try {
      const result = await work(controller.signal);
      await this.store.settle(taskId, { status: "completed", result });
    } catch (error) {
      await this.store.settle(taskId, this.settlementFor(taskId, error));
    } finally {
      clearTimeout(deadline);
      this.controllers.delete(taskId);
    }
  }

  private settlementFor(taskId: string, error: unknown): TaskSettlement {
    // A tool failure is a completed task whose result says so; only unexpected
    // errors fail the task, and their message never reaches the client.
    if (error instanceof ToolError) {
      return {
        status: "completed",
        result: {
          isError: true,
          content: [{ type: "text", text: `${error.code}: ${error.message}` }],
        },
      };
    }

    this.options.logger?.error({ taskId, err: toErrorMessage(error) }, "task failed");
    return {
      status: "failed",
      statusMessage: "The task failed unexpectedly.",
      error: { code: INTERNAL_ERROR, message: "Task failed" },
    };
  }
}

/** Everything but the owner, which is an access-control detail the client never sees. */
function toView(record: TaskRecord): TaskView {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => key !== "ownerId"),
  ) as TaskView;
}
