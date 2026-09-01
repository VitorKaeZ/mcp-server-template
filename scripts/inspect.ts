/**
 * A tiny 2026-07-28 inspector.
 *
 * The official MCP Inspector is a 2025-era client: it connects with `initialize`
 * and is served by this server's legacy compatibility path, so it can confirm the
 * server works but it cannot exercise the modern wire at all — no `server/discover`,
 * no `_meta` envelope, no `resultType`, no cache hints.
 *
 * This script drives the same server through the v2 client so you can see what a
 * 2026 client actually gets. Run it against either transport:
 *
 *   npm run inspect                       # spawns the built server over stdio
 *   npm run inspect -- http://host/mcp    # connects to a running HTTP server
 *   npm run inspect -- http://host/mcp --legacy   # force the 2025 path, like Inspector
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--"));
const mode = args.includes("--legacy") ? "legacy" : "auto";

function heading(text: string): void {
  process.stdout.write(`\n\x1b[1m${text}\x1b[0m\n`);
}

async function main(): Promise<void> {
  const client = new Client(
    { name: "mcp-template-inspect", version: "1.0.0" },
    { versionNegotiation: { mode } },
  );

  const transport = target
    ? new StreamableHTTPClientTransport(new URL(target))
    : new StdioClientTransport({ command: "node", args: ["dist/index.js"] });

  await client.connect(transport);

  heading("Connection");
  console.log(`  transport      ${target ?? "stdio (node dist/index.js)"}`);
  console.log(`  protocol era   ${client.getProtocolEra() ?? "unknown"}`);

  heading("Tools");
  const { tools } = await client.listTools();
  for (const tool of tools) {
    const ui = (tool._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri;
    console.log(`  ${tool.name}${ui ? "  \x1b[36m[has UI]\x1b[0m" : ""}`);
    console.log(`    ${tool.description ?? ""}`);
    if (tool.outputSchema) console.log(`    output schema: yes`);
  }

  heading("Resources");
  try {
    const { resources } = await client.listResources();
    if (resources.length === 0) console.log("  (none)");
    for (const resource of resources) {
      console.log(`  ${resource.uri}`);
      console.log(`    ${resource.mimeType ?? "unknown type"}`);
    }
  } catch {
    console.log("  (not supported by this server)");
  }

  heading("Sample call");
  const result = await client.callTool({
    name: "get_current_weather",
    arguments: { city: "Lisbon" },
  });
  const first = (result.content as Array<{ type: string; text?: string }> | undefined)?.[0];
  console.log(`  ${first?.text?.split("\n")[0] ?? "(no text content)"}`);
  console.log(`  structuredContent: ${result.structuredContent ? "present" : "absent"}`);

  await client.close();
  process.stdout.write("\n");
}

main().catch((error: unknown) => {
  process.stderr.write(`inspect failed: ${String(error)}\n`);
  process.exit(1);
});
