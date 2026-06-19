import { describe, expect, it } from "vitest";
import echoTool from "../src/tools/echo.tool.js";
import { fakeContext } from "./helpers.js";

describe("echo tool", () => {
  it("declares the expected metadata", () => {
    expect(echoTool.name).toBe("echo");
    expect(echoTool.inputSchema).toBeDefined();
  });

  it("echoes the message back", async () => {
    const result = await echoTool.handler({ message: "hello" }, fakeContext());
    expect(result).toEqual({ content: [{ type: "text", text: "hello" }] });
  });
});
