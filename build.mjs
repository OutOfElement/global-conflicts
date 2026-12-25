// Static client build for Cloudflare Pages.
// Output: dist/ (index.html + assets/), all asset URLs relative so the app
// works under any sub-path. The alerts endpoint is the Pages Function in
// functions/api/alerts.js — copy functions/ alongside dist/ when deploying
// (wrangler pages deploy does this automatically from the project root).
import tailwind from "bun-plugin-tailwind";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

const result = await Bun.build({
  entrypoints: ["./client/src/main.tsx"],
  outdir: "./dist/assets",
  minify: true,
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
  naming: { entry: "index-[hash].[ext]", chunk: "chunk-[hash].[ext]", asset: "asset-[hash].[ext]" },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const js = result.outputs.find((o) => o.path.endsWith(".js"));
const css = result.outputs.find((o) => o.path.endsWith(".css"));
if (!js) throw new Error("no JS output");
const jsName = js.path.split("/").pop();
const cssName = css ? css.path.split("/").pop() : null;

let html = await readFile("./client/index.html", "utf8");
html = html.replace(
  /<script src="\.\/src\/main\.tsx" type="module"><\/script>/,
  (cssName ? `<link rel="stylesheet" crossorigin href="./assets/${cssName}">` : "") +
    `<script type="module" crossorigin src="./assets/${jsName}"></script>`,
);
await mkdir("./dist", { recursive: true });
await writeFile("./dist/index.html", html);
console.log("built dist/index.html", jsName, cssName ?? "(no css)");
