import { describe, expect, it } from "vitest";
import { discoverTools } from "../src/core/tool-registry.js";
import { isToolDefinition } from "../src/core/tool.js";
import { silentLogger } from "./helpers.js";

describe("tool registry discovery", () => {
  it("discovers the example tools and they all satisfy the contract", async () => {
    const tools = await discoverTools(silentLogger);
    const names = tools.map((t) => t.name);

    expect(names).toContain("echo");
    expect(names).toContain("get_resource");
    expect(tools.every(isToolDefinition)).toBe(true);
  });

  it("produces no duplicate tool names", async () => {
    const tools = await discoverTools(silentLogger);
    const names = tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
