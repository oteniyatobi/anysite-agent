// A separate program using the connector the way any MCP app would.
// node examples/second-agent.js https://openlibrary.org "Chinua Achebe"
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [url = "https://openlibrary.org", query = "Chinua Achebe"] = process.argv.slice(2);
const client = new Client({ name: "second-agent", version: "1.0.0" });
await client.connect(new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("../src/mcp.js", import.meta.url))],
}));

async function call(name, args) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}

try {
  const site = await call("connect_site", { url });
  console.log(`Connected to ${site.title}. It can: ${site.tools.map((t) => t.name).join(", ")}`);
  const found = await call("use_site", { site: site.site, tool: "search", args: { query } });
  console.log(`Searched for "${query}" and landed on ${found.url}`);
  for (const item of found.items.slice(0, 5)) console.log(`- ${item.name}\n  ${item.link}`);
} catch (error) {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
