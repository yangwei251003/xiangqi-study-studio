import { defineConfig } from "vite";
import { mkdirSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";

const destination = resolve("public/engine/vendor");
mkdirSync(destination, { recursive: true });
for (const file of [
  "stockfish.js",
  "stockfish.wasm",
  "stockfish.worker.js",
  "Copying.txt",
  "AUTHORS",
]) {
  copyFileSync(
    resolve("node_modules/fairy-stockfish-nnue.wasm", file),
    resolve(destination, file),
  );
}
const licenses = resolve("public/licenses");
mkdirSync(licenses, { recursive: true });
for (const [label, path] of [
  ["three", "three/LICENSE"],
  ["rules", "@pikafish-js/rules/LICENSE"],
  ["rules-notice", "@pikafish-js/rules/NOTICE"],
  ["supabase-js", "@supabase/supabase-js/LICENSE"],
]) {
  copyFileSync(
    resolve("node_modules", path),
    resolve(licenses, label + ".txt"),
  );
}
copyFileSync(resolve("LICENSE"), resolve(licenses, "project-AGPL.txt"));
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
export default defineConfig({
  base: "./",
  server: { headers },
  preview: { headers },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          board3d: ["three", "three/addons/controls/OrbitControls.js"],
          cloud: ["@supabase/supabase-js"],
        },
      },
    },
  },
});
