import { blockedReason } from "./safety.js";

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

function unique(name, used) {
  let result = name;
  for (let n = 2; used.has(result); n++) result = `${name}_${n}`;
  used.add(result);
  return result;
}

/** Turn the forms found on a page into tools another agent can call. */
export function buildTools(forms) {
  const used = new Set(["read_page", "open_link"]);
  const tools = [];
  const blocked = [];
  const seen = new Set();

  for (const form of forms) {
    const title = form.label || form.submit || form.fields[0].label || form.fields[0].name || "form";
    const reason = blockedReason(form);
    if (reason) {
      blocked.push({ action: title, reason });
      continue;
    }
    // Sites often repeat one search box for mobile, sticky headers and so on.
    const key = JSON.stringify([form.action, form.fields.map((f) => f.name)]);
    if (form.action && seen.has(key)) continue;
    seen.add(key);

    const names = new Set();
    let hasQuery = false;
    const inputs = [];
    for (const field of form.fields) {
      // Radio buttons and checkboxes keep the site's own defaults in this version.
      if (!["text", "search", "select"].includes(field.type)) continue;
      const isQuery = !hasQuery && field.type !== "select";
      if (isQuery) hasQuery = true;
      inputs.push({
        name: unique(isQuery ? "query" : slug(field.name || field.label) || "field", names),
        description: field.label || field.name || "Search words",
        required: isQuery || field.required,
        options: field.options,
        selector: field.selector,
        type: field.type,
      });
    }
    tools.push({
      name: unique("search", used),
      description: `Search this site (${title})`,
      form: form.selector,
      inputs,
    });
  }
  return { tools, blocked };
}
