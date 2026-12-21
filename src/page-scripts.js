// These functions run inside the web page, so they must not use anything outside themselves.

/** List every form, and every search box that sits outside a form. */
export function findForms() {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 120);

  // Web components keep their content in separate "shadow" trees that a normal query misses.
  const roots = [document];
  for (const root of roots) {
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  }
  const findAll = (selector) => roots.flatMap((root) => [...root.querySelectorAll(selector)]);

  const selectorFor = (el) => {
    const root = el.getRootNode();
    const prefix = root === document ? "" : `${selectorFor(root.host)} >> `;
    if (el.id && root.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) return `${prefix}#${CSS.escape(el.id)}`;
    const parts = [];
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const same = [...node.parentNode.children].filter((c) => c.localName === node.localName);
      parts.unshift(`${CSS.escape(node.localName)}:nth-of-type(${same.indexOf(node) + 1})`);
    }
    return `${prefix}${root === document ? "html > " : ""}${parts.join(" > ")}`;
  };

  const labelFor = (el) =>
    clean(el.getAttribute("aria-label") || el.labels?.[0]?.innerText || el.getAttribute("placeholder") || el.title);

  const typeOf = (el) => {
    if (el.localName === "select") return "select";
    if (el.localName === "textarea") return el.getAttribute("role") === "combobox" || el.name === "q" ? "text" : "textarea";
    return ["url", "number", "date"].includes(el.type) ? "text" : el.type;
  };

  const describe = (el) => ({
    selector: selectorFor(el),
    name: el.name || "",
    label: labelFor(el),
    type: typeOf(el),
    required: el.required,
    options: el.localName === "select"
      ? [...el.options].slice(0, 50).map((o) => ({ value: o.value, label: clean(o.text) }))
      : undefined,
  });

  const usable = (el) => !el.disabled && !["hidden", "submit", "button", "reset", "image"].includes(el.type);
  const all = findAll("input, select, textarea").filter(usable);

  const forms = findAll("form").map((form) => {
    const submit = form.querySelector("button:not([type=button]), input[type=submit]");
    return {
      selector: selectorFor(form),
      // getAttribute, because a field called "method" or "action" hides the real property.
      method: (form.getAttribute("method") || "get").toLowerCase(),
      action: form.getAttribute("action") || "",
      role: form.getAttribute("role") || (form.closest("[role=search], search") ? "search" : ""),
      label: clean(form.getAttribute("aria-label")),
      submit: clean(submit?.innerText || submit?.value || submit?.getAttribute("aria-label")),
      fields: all.filter((el) => el.form === form).map(describe),
    };
  });

  const loose = all
    .filter((el) => !el.form && (el.type === "search" || el.getAttribute("role") === "searchbox" || /search/i.test(labelFor(el))))
    .map((el) => ({
      selector: null, method: "get", action: "", role: "search", label: labelFor(el), submit: "", fields: [describe(el)],
    }));

  return [...forms, ...loose].filter((f) => f.fields.length > 0);
}

/** Return the readable text, the links, and the best guess at the main list of results. */
export function readPage({ maxText, maxLinks, maxItems }) {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const chrome = "nav, header, footer, aside, [role=navigation], [role=banner], [role=contentinfo]";
  const main = document.querySelector("main, [role=main]") || document.body;
  if (!main) return { title: document.title, text: "", truncated: false, links: [], items: [] };
  const isHttp = (a) => /^https?:/.test(a.href);
  const here = location.href.split("#")[0];
  const leaves = (a) => isHttp(a) && a.href.split("#")[0] !== here;
  const PRICE = /(?:[$€£¥₦₹]|\b(?:USD|EUR|GBP|NGN|RWF|KES|ZAR|Rs\.?)\s?)\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:USD|EUR|GBP|NGN|RWF|KES|ZAR|€|£)/;

  // Results are usually siblings built from the same template, each with a link.
  const groups = [];
  for (const parent of main.querySelectorAll("*")) {
    if (parent.children.length < 3 || parent.closest(chrome)) continue;
    const byShape = new Map();
    for (const child of parent.children) {
      const key = `${child.localName}.${child.classList[0] ?? ""}`;
      if (!byShape.has(key)) byShape.set(key, []);
      byShape.get(key).push(child);
    }
    for (const els of byShape.values()) {
      const good = els.filter((el) => visible(el) && [el, ...el.querySelectorAll("a[href]")].some((a) => a.href && leaves(a)));
      if (good.length < 3) continue;
      const lengths = good.map((el) => Math.min(clean(el.innerText).length, 400));
      const average = lengths.reduce((a, b) => a + b, 0) / good.length;
      if (average < 15) continue;
      const headings = good.filter((el) => el.querySelector("h1,h2,h3,h4,h5,h6")).length / good.length;
      groups.push({ good, score: Math.min(good.length, 30) * average * (1 + 2 * headings) });
    }
  }
  groups.sort((a, b) => b.score - a.score);

  const items = (groups[0]?.good ?? []).slice(0, maxItems).map((el) => {
    const heading = el.querySelector("h1,h2,h3,h4,h5,h6");
    const links = [...(el.matches("a[href]") ? [el] : []), ...el.querySelectorAll("a[href]")].filter(leaves);
    const link = links.find((a) => heading?.contains(a) || a.contains(heading)) || links.find((a) => clean(a.innerText)) || links[0];
    const text = clean(el.innerText);
    const named = heading?.querySelector("a[title]")?.title;
    const item = {
      name: clean(named || heading?.innerText || link.innerText || link.title).slice(0, 200) || text.slice(0, 100),
      link: link.href,
      text: text.slice(0, 400),
    };
    const price = text.match(PRICE)?.[0];
    if (price) item.price = price.trim();
    return item;
  });

  const links = [];
  const seen = new Set();
  for (const a of document.querySelectorAll("a[href]")) {
    const text = clean(a.innerText).slice(0, 100);
    if (!text || !isHttp(a) || !visible(a) || seen.has(a.href)) continue;
    seen.add(a.href);
    links.push({ text, url: a.href });
    if (links.length >= maxLinks) break;
  }

  const text = main.innerText.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return { title: document.title, text: text.slice(0, maxText), truncated: text.length > maxText, links, items };
}
