import path from "node:path";
const root = path.resolve(import.meta.dir, "../dist"),
  port = Number(process.env.PORT || 8213);
Bun.serve({
  port,
  async fetch(request) {
    const p = decodeURIComponent(new URL(request.url).pathname),
      file = path.resolve(
        root,
        "." + p + (p.endsWith("/") ? "index.html" : ""),
      );
    if (file !== root && !file.startsWith(root + path.sep))
      return new Response("Forbidden", { status: 403 });
    const body = Bun.file(file);
    return (await body.exists())
      ? new Response(body)
      : new Response("Not found", { status: 404 });
  },
});
console.log(`http://localhost:${port}`);
