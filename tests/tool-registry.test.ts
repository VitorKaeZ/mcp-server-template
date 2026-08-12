import { describe, expect, it } from "vitest";
import { discoverTools } from "../src/core/tool-registry.js";
import { isToolDefinition } from "../src/core/tool.js";
import { silentLogger } from "./helpers.js";

describe("tool registry discovery", () => {
  it("discovers the example tools and they all satisfy the contract", async () => {
    const tools = await discoverTools(silentLogger);
    const names = tools.map((t) => t.name);

    expect(names).toContain("get_current_weather");
    expect(names).toContain("get_forecast");
    expect(tools.every(isToolDefinition)).toBe(true);
  });

  it("produces no duplicate tool names", async () => {
    const tools = await discoverTools(silentLogger);
    const names = tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("returns tools in a deterministic order", async () => {
    // 2026-07-28 asks servers to keep tools/list stable so clients can cache it
    // and LLM prompt caches keep hitting. Directory order is filesystem-dependent.
    const names = (await discoverTools(silentLogger)).map((t) => t.name);
    expect(names).toEqual([...names].sort());
  });
});
