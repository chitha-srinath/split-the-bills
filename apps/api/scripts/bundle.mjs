// Packs the built API and its dependencies into a few dist/*.mjs files. Loading those instead of
// thousands of modules takes far less CPU, which decides how long Render's free plan needs to wake up.
import { build } from "esbuild";

await build({
  entryPoints: ["dist/server.js"],
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  splitting: true, // code that is only imported on demand stays unloaded
  minifyWhitespace: true, // names are kept, for readable stack traces
  minifySyntax: true,
  platform: "node",
  target: "node24",
  format: "esm",
  logLevel: "warning",
  // CommonJS dependencies expect these three, which ES modules don't have.
  banner: {
    js: `import { createRequire as __createRequire } from "node:module";
const require = __createRequire(import.meta.url);
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;`,
  },
});
