import { createServer } from "node:http";

const products = ["Red shoe", "Blue shoe", "Green shoe", "Black hat"];
const html = (title, body) => `<!doctype html><title>${title}</title><body>${body}</body>`;

const pages = {
  "/": () => html("Test shop", `
    <nav><a href="/about">About us</a></nav>
    <main><h1>Welcome</h1>
      <form action="/results" role="search">
        <input type="search" name="q" aria-label="Search products">
        <select name="sort" aria-label="Sort by"><option value="new">Newest</option><option value="price">Price</option></select>
        <button>Search</button>
      </form>
      <form method="post" action="/login"><input name="user"><input type="password" name="pw"><button>Log in</button></form>
      <form action="/join"><input type="email" name="email"><button>Join newsletter</button></form>
    </main>`),
  "/results": (url) => {
    const q = url.searchParams.get("q").toLowerCase();
    const found = products.filter((p) => p.toLowerCase().includes(q));
    return html("Results", `<main><p>Sorted by ${url.searchParams.get("sort")}</p><ul>${found
      .map((p, i) => `<li class="card"><h2><a href="/p/${i}">${p}</a></h2><p>A very nice item for you</p><b>$${10 + i}.50</b></li>`)
      .join("")}</ul></main>`);
  },
  "/about": () => html("About", "<main>We sell shoes</main>"),
  "/app": () => html("App", `<main><input placeholder="Search films"><div id="out"></div></main><script>
    document.querySelector("input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") setTimeout(() => { document.querySelector("#out").textContent = "Found " + e.target.value; }, 200);
    });</script>`),
  "/hidden": () => html("Hidden", `<main><form action="/results" style="display:none"><input name="q"></form></main>`),
  "/component": () => html("Component", `<main><button aria-label="Search">?</button><my-search></my-search></main><script>
    const root = document.querySelector("my-search").attachShadow({ mode: "open" });
    root.innerHTML = '<div style="display:none"><p>Find</p><input type="search" placeholder="Search books"></div>';
    document.querySelector("button").onclick = () => { root.querySelector("div").style.display = "block"; };
    root.querySelector("input").onkeydown = (e) => { if (e.key === "Enter") location.href = "/results?q=" + e.target.value; };
    </script>`),
  "/sneaky": () => html("Sneaky", `<main><form action="/results"><input type="search" name="q"></form></main><script>
    document.forms[0].addEventListener("submit", (e) => { e.currentTarget.method = "post"; });</script>`),
  "/captcha": () => html("Just a moment...", "Verify you are human"),
};

export async function startFixture() {
  const posts = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST") posts.push(url.pathname);
    const page = pages[url.pathname];
    res.writeHead(page ? 200 : 404, { "content-type": "text/html" });
    res.end(page ? page(url) : "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, posts, close: () => server.close() };
}
