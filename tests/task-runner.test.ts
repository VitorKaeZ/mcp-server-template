import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { InMemoryTaskStore } from "../src/tasks/task-store.js";
import { TaskCapacityError, TaskRunner } from "../src/tasks/task-runner.js";
import { ToolError } from "../src/utils/errors.js";

const TTL_MS = 60_000;
const ALICE = "client-a:alice";
const BOB = "client-a:bob";

const textResult = (text: string): CallToolResult => ({ content: [{ type: "text", text }] });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function newRunner(maxActive = 10) {
  const store = new InMemoryTaskStore();
  const runner = new TaskRunner(store, { ttlMs: TTL_MS, pollIntervalMs: 1_000, maxActive });
  return { store, runner };
}

/** Let the detached work promise settle. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("TaskRunner", () => {
  it("hands back a working task with an unguessable id and the freshness hints", async () => {
    const { runner } = newRunner();
    const work = deferred<CallToolResult>();

    const created = await runner.start(ALICE, () => work.promise);

    expect(created).toMatchObject({
      resultType: "task",
      status: "working",
      ttlMs: TTL_MS,
      pollIntervalMs: 1_000,
      createdAt: "2026-11-28T12:00:00.000Z",
    });
    expect(created.taskId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("delivers the tool result inline once the work completes", async () => {
    const { runner } = newRunner();
    const { taskId } = await runner.start(ALICE, async () => textResult("done"));
    await flush();

    const view = await runner.get(taskId, ALICE);

    expect(view).toMatchObject({ status: "completed", result: textResult("done") });
  });

  it("never shows a task to another principal", async () => {
    const { runner } = newRunner();
    const { taskId } = await runner.start(ALICE, async () => textResult("secret"));
    await flush();

    expect(await runner.get(taskId, BOB)).toBeUndefined();
    expect(await runner.cancel(taskId, BOB)).toBe(false);
  });

  it("reports a ToolError as a completed task with an error result", async () => {
    const { runner } = newRunner();
    const { taskId } = await runner.start(ALICE, async () => {
      throw new ToolError("city not found", "NOT_FOUND");
    });
    await flush();

    const view = await runner.get(taskId, ALICE);

    expect(view?.status).toBe("completed");
    expect(view?.result).toEqual({
      isError: true,
      content: [{ type: "text", text: "NOT_FOUND: city not found" }],
    });
  });

  it("reports an unexpected failure as failed, without leaking the message", async () => {
    const { runner } = newRunner();
    const { taskId } = await runner.start(ALICE, async () => {
      throw new Error("db password is hunter2");
    });
    await flush();

    const view = await runner.get(taskId, ALICE);

    expect(view?.status).toBe("failed");
    expect(view?.error).toEqual({ code: -32603, message: "Task failed" });
  });

  it("cancels cooperatively: aborts the work and ignores a late result", async () => {
    const { runner } = newRunner();
    const work = deferred<CallToolResult>();
    let signal: AbortSignal | undefined;
    const { taskId } = await runner.start(ALICE, (s) => {
      signal = s;
      return work.promise;
    });

    expect(await runner.cancel(taskId, ALICE)).toBe(true);
    work.resolve(textResult("too late"));
    await flush();

    expect(signal?.aborted).toBe(true);
    expect((await runner.get(taskId, ALICE))?.status).toBe("cancelled");
  });

  it("fails a task that outlives its ttl and then forgets it", async () => {
    const { runner } = newRunner();
    const work = deferred<CallToolResult>();
    const { taskId } = await runner.start(ALICE, () => work.promise);

    await vi.advanceTimersByTimeAsync(TTL_MS);
    expect(await runner.get(taskId, ALICE)).toBeUndefined();
  });

  it("refuses new tasks beyond the active limit", async () => {
    const { runner } = newRunner(1);
    await runner.start(ALICE, () => deferred<CallToolResult>().promise);

    await expect(runner.start(ALICE, async () => textResult("x"))).rejects.toBeInstanceOf(
      TaskCapacityError,
    );
  });
});
