import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Builds the chart's page into dist/<mode>/ with one React version: `--mode react-18` or `--mode react-19`.
// `vite preview` serves both from dist/. It is React's development build, whose warnings and StrictMode
// checks the specs watch; the JSX is compiled as `npm run build` compiles it, onto react/jsx-runtime.
export default defineConfig(({ mode, isPreview }) => ({
  root: at("."),
  base: "./",
  logLevel: "error",
  define: { "process.env.NODE_ENV": '"development"' },
  esbuild: { jsx: "automatic", jsxDev: false },
  resolve: {
    alias: [
      { find: /^react(?=\/|$)/, replacement: at(mode === "react-18" ? "../../node_modules/react-18" : "../../node_modules/react") },
      { find: /^react-dom(?=\/|$)/, replacement: at(mode === "react-18" ? "../../node_modules/react-dom-18" : "../../node_modules/react-dom") },
      { find: /^pomade-kit\/cards$/, replacement: at("../../src/cards/index.ts") },
      { find: /^pomade-kit\/cards\/react$/, replacement: at("../../src/cards/react/index.ts") },
      { find: "pomade-kit/tokens.css", replacement: at("../../src/tokens/tokens.css") },
    ],
  },
  build: { outDir: isPreview ? "dist" : `dist/${mode}`, emptyOutDir: true, minify: false },
}));
