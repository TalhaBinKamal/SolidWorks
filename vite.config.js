import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const dir = dirname(createRequire(import.meta.url).resolve("occt-import-js"));
const files = [
  "occt-import-js.js",
  "occt-import-js.wasm",
  "license.occt-import-js.txt",
  "license.occt.txt",
];

// Keep the unmodified OpenCascade loader and its WASM together, outside the initial bundle.
export default {
  // SSR geometry checks create short-lived Vite servers with configFile:false.
  // Avoid invalidating a running dev server's worker imports during tests.
  cacheDir: "node_modules/.vite-cad",
  optimizeDeps: { include: ["cfb", "saxes"] },
  // cfb 1.2.2 wraps its CommonJS export in a runtime require check that
  // fails in a bundled browser worker. Keep the export in that bundle.
  worker: {
    plugins: () => [
      {
        name: "cfb-worker-export",
        enforce: "pre",
        transform(code, id) {
          if (id.endsWith("/cfb/cfb.js"))
            return code.replace("typeof require !== 'undefined' && ", "");
        },
      },
    ],
  },
  plugins: [
    {
      name: "iges-runtime",
      configureServer(server) {
        server.middlewares.use("/iges", (req, res, next) => {
          const file = req.url.slice(1);
          if (!files.includes(file)) return next();
          res.setHeader(
            "Content-Type",
            file.endsWith(".wasm")
              ? "application/wasm"
              : file.endsWith(".js")
                ? "text/javascript"
                : "text/plain",
          );
          res.end(readFileSync(join(dir, file)));
        });
      },
      generateBundle() {
        for (const file of files)
          this.emitFile({
            type: "asset",
            fileName: "iges/" + file,
            source: readFileSync(join(dir, file)),
          });
      },
    },
  ],
};
