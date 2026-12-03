// Build de produção do app web: bundle com esbuild + arquivos com hash + service worker versionado.
import { build, context } from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, readFileSync, writeFileSync, cpSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const watch = process.argv.includes("--watch");

const options = {
  entryPoints: { app: join(root, "src/main.tsx") },
  bundle: true,
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  format: "esm",
  target: ["es2022", "safari16"],
  jsx: "automatic",
  outdir: join(dist, "assets"),
  entryNames: "[name]-[hash]",
  loader: { ".css": "css" },
  metafile: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": watch ? '"development"' : '"production"' },
  logLevel: "info",
};

function finalize(result) {
  const outputs = Object.keys(result.metafile.outputs).map((p) => p.split("/assets/")[1]);
  const js = outputs.find((f) => f.endsWith(".js"));
  const css = outputs.find((f) => f.endsWith(".css"));
  cpSync(join(root, "public"), dist, { recursive: true });
  const html = readFileSync(join(root, "index.html"), "utf8")
    .replace("%APP_JS%", `/assets/${js}`)
    .replace("%APP_CSS%", `/assets/${css}`);
  writeFileSync(join(dist, "index.html"), html);
  const version = createHash("sha256").update(js + css).digest("hex").slice(0, 12);
  const assets = readdirSync(join(dist, "assets")).map((f) => `/assets/${f}`);
  const sw = readFileSync(join(root, "src/sw.js"), "utf8")
    .replace("%VERSION%", version)
    .replace("%PRECACHE%", JSON.stringify(["/", "/manifest.webmanifest", "/icons/icon-192.png", ...assets]));
  writeFileSync(join(dist, "sw.js"), sw);
  console.log(`[web] built ${js} ${css} (sw ${version})`);
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, "assets"), { recursive: true });

if (watch) {
  const ctx = await context({ ...options, plugins: [{ name: "finalize", setup: (b) => b.onEnd((r) => !r.errors.length && finalize(r)) }] });
  await ctx.watch();
} else {
  finalize(await build(options));
}
