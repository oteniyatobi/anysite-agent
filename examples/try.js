// node examples/try.js https://en.wikipedia.org "Kigali"
import { connect } from "../src/index.js";

const [url, query] = process.argv.slice(2);
if (!url) {
  console.error('Usage: node examples/try.js <url> ["search words"]');
  process.exit(1);
}

const started = Date.now();
let site;
try {
  site = await connect(url);
  const info = site.describe();
  console.log(`${info.title} (${info.url})`);
  for (const tool of info.tools) console.log(`  can: ${tool.name}(${tool.inputs.map((i) => i.name).join(", ")})`);
  for (const b of info.blocked) console.log(`  blocked: ${b.action}. ${b.reason}`);

  if (query) {
    const search = info.tools.find((t) => t.name === "search");
    if (!search) throw new Error("No search was found on this page");
    const result = await site.call("search", { query });
    console.log(`Results from ${result.url}: ${result.items.length} items, ${result.text.length} characters of text`);
    for (const item of result.items.slice(0, 5)) console.log(`  - ${item.name}${item.price ? ` | ${item.price}` : ""}`);
  }
} catch (error) {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await site?.close();
  console.log(`${((Date.now() - started) / 1000).toFixed(1)}s`);
}
