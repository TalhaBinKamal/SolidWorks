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
