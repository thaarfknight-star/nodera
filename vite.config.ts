import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function copyLibredwgWasm(): Plugin {
  const srcWasm = path.resolve(
    __dirname,
    "node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm"
  );
  return {
    name: "copy-libredwg-wasm",
    configureServer(server) {
      server.middlewares.use("/wasm/libredwg-web.wasm", (_req, res, next) => {
        if (fs.existsSync(srcWasm)) {
          res.setHeader("Content-Type", "application/wasm");
          fs.createReadStream(srcWasm).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      if (!fs.existsSync(srcWasm)) return;
      const outDir = path.resolve(__dirname, "dist/wasm");
      fs.mkdirSync(outDir, { recursive: true });
      fs.copyFileSync(srcWasm, path.join(outDir, "libredwg-web.wasm"));
    },
  };
}

export default defineConfig({
  plugins: [react(), copyLibredwgWasm()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
});
