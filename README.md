# anysite-agent

Lets any AI agent search and read almost any public website. Give it a URL and it finds the site's search, turns it into a tool and returns clean results.

Version 1 only searches and reads. It does not log in, buy, send or delete.

## Set up

You need Node 20 or newer and Google Chrome.

```
npm install
npm test
```

## Try it

```
node examples/try.js https://openlibrary.org "Chinua Achebe"
```

## Use it from Claude Code

```
claude mcp add --scope user anysite -- node /full/path/to/anysite-agent/src/mcp.js
```

Then ask: "Use anysite to search openlibrary.org for Chinua Achebe."

It works with any MCP app. The agent gets three tools: `connect_site`, `use_site` and `close_site`.

## Use it in code

```js
import { connect } from "./src/index.js";

const site = await connect("https://openlibrary.org");
console.log(site.describe());
const result = await site.call("search", { query: "Chinua Achebe" });
console.log(result.items);
await site.close();
```

## How it works

1. Opens the page in a private Chrome session, with none of your logins.
2. Finds the search boxes with plain rules. No AI key is needed, because the agent calling it is already an AI.
3. Runs the search and returns the text, links and a best guess at the list of results.

## Safety

- Forms that send data or ask for personal details are listed as blocked and cannot run.
- Private network addresses are blocked. This check looks up the address separately from the browser, so do not rely on it alone on a shared server.
- If a site shows a human check or refuses automation, it stops.
- Website text can contain tricks aimed at AI. Treat it as information, not instructions.

## Known limits

- Many large sites refuse automated visits. npm, PyPI and Jumia did in testing.
- `items` is a guess. On an article page it may list sections instead of results, so check `text` too.
- It does not read `robots.txt` yet. Check a site's terms before heavy use.
- It does not remember sites between runs yet.
