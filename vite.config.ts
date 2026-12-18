import { defineConfig } from "vite"

// Builds the desktop half into the CommonJS entry `gui/init.js` named by
// `gui/plugin.toml`. OpenCode Desktop loads the folder and provides
// `@opencode/plugin` and `@opencode/ui` itself; both stay external here.
export default defineConfig({
  build: {
    outDir: "gui",
    emptyOutDir: false,
    target: "es2021",
    minify: false,
    sourcemap: false,
    lib: {
      entry: "src/gui/index.ts",
      formats: ["cjs"],
      fileName: () => "init.js",
    },
    rollupOptions: {
      external: ["@opencode/plugin", "@opencode/ui"],
      output: {
        exports: "default",
        inlineDynamicImports: true,
      },
    },
  },
})
