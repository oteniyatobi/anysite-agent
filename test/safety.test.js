import assert from "node:assert/strict";
import { test } from "node:test";
import { assertPublicUrl, blockedReason, isPrivateAddress } from "../src/safety.js";

test("blocks private and unusual addresses", async () => {
  for (const url of [
    "http://localhost", "http://127.0.0.1", "http://192.168.1.1", "http://169.254.169.254", "http://[::1]",
    "http://2130706433", "http://[::ffff:127.0.0.1]", "file:///c:/secret.txt", "javascript:alert(1)",
    "https://a:b@example.com", "nonsense",
  ]) {
    await assert.rejects(assertPublicUrl(url), undefined, url);
  }
});

test("tells public addresses from private ones", () => {
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  assert.equal(isPrivateAddress("2606:4700::1111"), false);
  assert.equal(isPrivateAddress("10.1.2.3"), true);
});

test("only clear search forms may run", () => {
  const form = (fields, extra = {}) => ({
    method: "get", role: "", action: "", label: "", submit: "",
    fields: fields.map((f) => ({ type: "text", name: "", label: "", ...f })), ...extra,
  });
  assert.equal(blockedReason(form([{ name: "q" }])), null);
  assert.ok(blockedReason(form([{ name: "q" }], { method: "post" })));
  assert.ok(blockedReason(form([{ name: "q" }, { type: "password" }])));
  assert.ok(blockedReason(form([{ name: "coupon" }])));
});
