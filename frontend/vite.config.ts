import { defineConfig } from "vite";
// Classic deferred script so WebView2 can load the bundle directly from file://.
export default defineConfig({
  base: "./",
  build: {
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
  plugins: [
    {
      name: "desktop-file",
      apply: "build",
      transformIndexHtml(html) {
        return html
          .replace('type="module" crossorigin', "defer")
          .replace('rel="stylesheet" crossorigin', 'rel="stylesheet"');
      },
    },
  ],
});
