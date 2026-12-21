import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const privateNets = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) privateNets.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) privateNets.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(ip) {
  const family = isIP(ip);
  if (!family) return true;
  // BlockList also matches IPv4-mapped IPv6 addresses against the IPv4 rules.
  return privateNets.check(ip, family === 6 ? "ipv6" : "ipv4");
}

/**
 * Reject anything that is not a public http(s) address, so a web page cannot
 * steer an agent into the user's router, local servers or files.
 */
export async function assertPublicUrl(input, { allowPrivate = false } = {}) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error(`Not a valid URL: ${input}`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`Only http and https URLs are allowed, not ${url.protocol}`);
  }
  if (url.username || url.password) throw new Error("URLs containing a username or password are not allowed");
  if (allowPrivate) return url;

  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses;
  try {
    addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  } catch {
    throw new Error(`Could not find the site ${host}`);
  }
  if (addresses.some(isPrivateAddress)) throw new Error(`${host} is a private network address, which is blocked`);
  return url;
}

const SENSITIVE = /passw|e-?mail|phone|\btel\b|card|cvv|cvc|iban|address|message|comment|username/i;
const SEARCH = /search|query|keyword|find|buscar|recherche|suche/i;

/** Version 1 runs searches only. Returns why a form is blocked, or null if it may run. */
export function blockedReason(form) {
  if (form.method !== "get") return "It submits data to the site";
  for (const f of form.fields) {
    if (["password", "email", "tel", "file", "textarea"].includes(f.type)) return `It asks for a ${f.type} field`;
    if (SENSITIVE.test(`${f.name} ${f.label}`)) return "It asks for personal details";
  }
  const text = form.fields.find((f) => ["text", "search"].includes(f.type));
  if (!text) return "It is not a search form";
  const hints = `${form.role} ${form.action} ${form.label} ${form.submit}`;
  const isSearch =
    form.fields.some((f) => f.type === "search" || /^(q|s|k|kw)$/i.test(f.name) || SEARCH.test(`${f.name} ${f.label}`)) ||
    SEARCH.test(hints);
  return isSearch ? null : "It is not clearly a search form";
}
