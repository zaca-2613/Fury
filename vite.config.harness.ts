import { defineConfig } from 'vite';
// Test-only build of the UI harness (classic script so it opens from file:// in a headless browser).
export default defineConfig({
  base: './', build: { outDir: '.test-ui', emptyOutDir: true, target: 'es2022', rollupOptions: { input: 'tools/ui-harness/index.html', output: { format: 'iife', entryFileNames: 'harness.js', inlineDynamicImports: true, assetFileNames: 'harness.[ext]' } } },
  plugins: [{ name: 'classic-script', transformIndexHtml: (html: string) => html.replace(/<script type="module" crossorigin/g, '<script defer') }],
});
