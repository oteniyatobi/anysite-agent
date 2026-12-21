import { chromium } from "playwright";
import { buildTools } from "./discover.js";
import { findForms, readPage } from "./page-scripts.js";
import { assertPublicUrl } from "./safety.js";

const LIMITS = { maxText: 8000, maxLinks: 60, maxItems: 20 };
const BLOCK_PAGE = /captcha|verify (that )?you are (a )?human|are you a robot|unusual traffic|just a moment|access denied|attention required/i;

const BUILT_IN = [
  { name: "read_page", description: "Read the page that is open now", inputs: [] },
  {
    name: "open_link",
    description: "Open a link on this site and read it",
    inputs: [{ name: "url", description: "A full URL, or a path on this site", required: true }],
  },
];

async function launch(headless) {
  try {
    return await chromium.launch({ channel: "chrome", headless });
  } catch {
    try {
      return await chromium.launch({ headless });
    } catch (error) {
      throw new Error("No browser found. Install Google Chrome, or run: npx playwright install chromium", { cause: error });
    }
  }
}

// All sites share one browser, each with its own private session. It closes with the last site.
let shared = null;
let users = 0;

async function acquireBrowser(headless) {
  users++;
  try {
    if (!shared || !(await shared).isConnected()) shared = launch(headless);
    return await shared;
  } catch (error) {
    users--;
    shared = null;
    throw error;
  }
}

async function releaseBrowser() {
  if (--users > 0) return;
  const browser = shared;
  shared = null;
  await (await browser)?.close();
}

const baseDomain = (host) => host.replace(/^www\./, "");
const sameSite = (a, b) => {
  const [x, y] = [baseDomain(a), baseDomain(b)];
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
};

/** Open a website and work out what an agent can do there. */
export async function connect(url, options = {}) {
  const start = await assertPublicUrl(url, options);
  const site = new Site(await acquireBrowser(options.headless ?? true), options);
  try {
    await site._open(start.href);
    return site;
  } catch (error) {
    await site.close();
    throw error;
  }
}

export class Site {
  #browser;
  #context;
  #closed = false;
  #options;
  #page;
  #violation = null;
  #queue = Promise.resolve();
  #tools = [];
  #blocked = [];

  constructor(browser, options) {
    this.#browser = browser;
    this.#options = options;
  }

  /** Used by connect(). */
  async _open(url) {
    const context = this.#context = await this.#browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
    const hosts = new Map();
    const check = (target) => {
      const { host } = new URL(target);
      if (!hosts.has(host)) hosts.set(host, assertPublicUrl(target, this.#options).then(() => null, (e) => e));
      return hosts.get(host);
    };
    await context.route("**/*", async (route) => {
      const request = route.request();
      const target = request.url();
      if (/^(data|blob|about):/.test(target)) return route.continue();
      const isPage = request.isNavigationRequest() && request.frame() === this.#page?.mainFrame();
      let problem = await check(target);
      if (!problem && isPage && request.method() !== "GET") {
        problem = new Error("The site tried to submit data, which this version does not allow");
      }
      if (!problem) return route.continue();
      if (isPage) this.#violation = problem;
      return route.abort("blockedbyclient");
    });
    this.#page = await context.newPage();
    // Extra tabs are never needed, and would escape the checks made on this page.
    context.on("page", (page) => page !== this.#page && page.close().catch(() => {}));
    this.#page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));

    await this.#goto(url);
    this.home = this.#page.url();
    this.title = await this.#page.title();
    const { tools, blocked } = buildTools(await this.#page.evaluate(findForms));
    this.#tools = tools;
    this.#blocked = blocked;
  }

  /** What this site is, what an agent can do, and what is blocked. */
  describe() {
    return {
      url: this.home,
      title: this.title,
      tools: [...BUILT_IN, ...this.#tools].map(({ name, description, inputs }) => ({
        name,
        description,
        inputs: inputs.map(({ name, description, required, options }) => ({
          name, description, required, ...(options && { options }),
        })),
      })),
      blocked: this.#blocked,
    };
  }

  /** Run one tool. Calls run one at a time because they share a browser tab. */
  call(name, args = {}) {
    const run = this.#queue.then(() => this.#run(name, args));
    this.#queue = run.catch(() => {});
    return run;
  }

  async close() {
    if (this.#closed) return;
    this.#closed = true;
    await this.#context?.close().catch(() => {});
    await releaseBrowser();
  }

  async #run(name, args) {
    const tool = [...BUILT_IN, ...this.#tools].find((t) => t.name === name);
    if (!tool) throw new Error(`This site has no tool called "${name}"`);
    for (const key of Object.keys(args)) {
      if (!tool.inputs.some((i) => i.name === key)) throw new Error(`"${name}" has no input called "${key}"`);
    }
    for (const input of tool.inputs) {
      const value = args[input.name];
      if (value === undefined ? input.required : typeof value !== "string" || (input.required && !value.trim())) {
        throw new Error(`"${input.name}" must be text`);
      }
    }
    if (name === "open_link") await this.#openLink(args.url);
    else if (name !== "read_page") await this.#search(tool, args);
    return { url: this.#page.url(), ...(await this.#page.evaluate(readPage, LIMITS)) };
  }

  async #openLink(link) {
    const url = new URL(link, this.#page.url());
    if (!sameSite(url.hostname, new URL(this.home).hostname)) {
      throw new Error(`${url.hostname} is a different site. Connect to it separately`);
    }
    await assertPublicUrl(url.href, this.#options);
    await this.#goto(url.href);
  }

  async #search(tool, args) {
    if (this.#page.url() !== this.home) await this.#goto(this.home);
    let last;
    for (const input of tool.inputs) {
      if (args[input.name] === undefined) continue;
      const field = this.#page.locator(input.selector).first();
      if (input.type === "select") {
        const option = input.options.find((o) => o.value === args[input.name] || o.label === args[input.name]);
        if (!option) throw new Error(`"${args[input.name]}" is not an option for "${input.name}"`);
        await field.selectOption(option.value, { timeout: 5000 });
        continue;
      }
      last = field;
      if (!(await field.isVisible())) await this.#revealSearch(field);
      try {
        await field.fill(args[input.name], { timeout: 1500 });
      } catch {
        // Still hidden, so set the value directly.
        await field.evaluate((el, value) => {
          el.value = value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }, args[input.name], { timeout: 3000 });
      }
    }
    const before = this.#page.url();
    const moved = this.#page.waitForURL((u) => u.href !== before, { waitUntil: "commit", timeout: 5000 }).catch(() => {});
    if (await last.isVisible()) await last.press("Enter");
    else if (tool.form) await this.#page.locator(tool.form).first().evaluate((form) => form.requestSubmit());
    else throw new Error("The search box on this site could not be used");
    await moved;
    await this.#settle();
    await this.#check();
  }

  /** Many sites hide the search box until its icon is clicked. */
  async #revealSearch(field) {
    const icon = this.#page.getByRole("button", { name: /search/i }).filter({ visible: true }).first();
    if (!(await icon.count())) return;
    await icon.click({ timeout: 1500 }).catch(() => {});
    await field.waitFor({ state: "visible", timeout: 1500 }).catch(() => {});
  }

  async #goto(url) {
    this.#violation = null;
    let response;
    try {
      response = await this.#page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    } catch (error) {
      throw this.#violation ?? new Error(`Could not open ${url}: ${error.message.split("\n")[0]}`);
    }
    await this.#settle();
    await this.#check(response?.status());
  }

  async #settle() {
    await this.#page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
    await this.#page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  }

  /** Stop, rather than work around it, when a site refuses automated visits. */
  async #check(status = 200) {
    if (this.#violation) {
      const problem = this.#violation;
      this.#violation = null;
      throw problem;
    }
    // Redirects are not seen by the request filter, so check where we ended up.
    await assertPublicUrl(this.#page.url(), this.#options);
    const { title, text } = await this.#page.evaluate(() => ({
      title: document.title, text: document.body?.innerText.slice(0, 1500) ?? "",
    }));
    const short = text.length < 1500;
    if ([401, 403, 429].includes(status) || BLOCK_PAGE.test(title) || (short && BLOCK_PAGE.test(text))) {
      throw new Error(`${new URL(this.#page.url()).hostname} does not allow automated visits (status ${status})`);
    }
    if (status >= 400) throw new Error(`The site returned an error (status ${status})`);
  }
}
