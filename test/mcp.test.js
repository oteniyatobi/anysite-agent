import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startFixture } from "./fixture.js";

const serverPath = fileURLToPath(new URL("../src/mcp.js", import.meta.url));

async function startClient(t, env = {}) {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [serverPath], env: { ...process.env, ...env },
  }));
  t.after(() => client.close());
  return async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    return result.isError ? { error: text } : JSON.parse(text);
  };
}

test("another agent can connect, search and close through MCP", async (t) => {
  const shop = await startFixture();
  t.after(() => shop.close());
  const call = await startClient(t, { ANYSITE_ALLOW_PRIVATE: "1" });

  const info = await call("connect_site", { url: shop.url });
  assert.ok(info.tools.some((x) => x.name === "search"));
  const result = await call("use_site", { site: info.site, tool: "search", args: { query: "hat" } });
  assert.match(result.text, /Black hat/);
  assert.deepEqual(await call("close_site", { site: info.site }), { closed: true });
  assert.match((await call("use_site", { site: info.site, tool: "read_page" })).error, /not open/);
});

test("private addresses are blocked by default", async (t) => {
  const call = await startClient(t);
  assert.match((await call("connect_site", { url: "http://127.0.0.1:9" })).error, /private network/);
});
