import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect } from "../src/index.js";
import { startFixture } from "./fixture.js";

let shop;
let keepOpen; // Holds the shared browser open so each test does not restart it.
before(async () => {
  shop = await startFixture();
  keepOpen = await connect(shop.url, { allowPrivate: true });
});
after(async () => {
  await keepOpen?.close();
  shop.close();
});

async function open(t, path = "/") {
  const site = await connect(shop.url + path, { allowPrivate: true });
  t.after(() => site.close());
  return site;
}

test("lists the search tool and blocks forms that send data", async (t) => {
  const info = (await open(t)).describe();
  assert.deepEqual(info.tools.map((x) => x.name), ["read_page", "open_link", "search"]);
  assert.deepEqual(info.tools[2].inputs.map((x) => x.name), ["query", "sort"]);
  assert.equal(info.blocked.length, 2);
});

test("searches, applies a filter and returns clean items", async (t) => {
  const result = await (await open(t)).call("search", { query: "shoe", sort: "Price" });
  assert.equal(result.items.length, 3);
  const { name, link, price } = result.items[0];
  assert.deepEqual({ name, link, price }, { name: "Red shoe", link: `${shop.url}/p/0`, price: "$10.50" });
  assert.match(result.text, /Sorted by price/);
});

test("can search again after moving to another page", async (t) => {
  const site = await open(t);
  assert.match((await site.call("open_link", { url: "/about" })).text, /We sell shoes/);
  const [a, b] = await Promise.all([site.call("search", { query: "red" }), site.call("search", { query: "hat" })]);
  assert.match(a.text, /Red shoe/);
  assert.match(b.text, /Black hat/);
});

test("works on a search box that has no form", async (t) => {
  assert.match((await (await open(t, "/app")).call("search", { query: "Lagos" })).text, /Found Lagos/);
});

test("works when the search box is hidden", async (t) => {
  assert.match((await (await open(t, "/hidden")).call("search", { query: "hat" })).text, /Black hat/);
});

test("finds a search box inside a web component and opens it first", async (t) => {
  const site = await open(t, "/component");
  assert.match((await site.call("search", { query: "hat" })).text, /Black hat/);
});

test("stops a search form that turns into a POST", async (t) => {
  const site = await open(t, "/sneaky");
  await assert.rejects(site.call("search", { query: "hat" }), /submit data/);
  assert.deepEqual(shop.posts, []);
});

test("rejects wrong inputs, unknown tools and other sites", async (t) => {
  const site = await open(t);
  await assert.rejects(site.call("search", {}), /"query" must be text/);
  await assert.rejects(site.call("search", { query: "a", nope: "b" }), /no input called/);
  await assert.rejects(site.call("search", { query: "a", sort: "nope" }), /not an option/);
  await assert.rejects(site.call("buy", {}), /no tool called/);
  await assert.rejects(site.call("open_link", { url: "https://example.com" }), /different site/);
});

test("stops at a human check instead of getting around it", async () => {
  await assert.rejects(connect(`${shop.url}/captcha`, { allowPrivate: true }), /does not allow automated visits/);
});
