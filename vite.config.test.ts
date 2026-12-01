import { defineConfig } from 'vite';
// Test-only build: classic script so the page can be opened from file:// in headless browsers.
export default defineConfig({
  base: './',
  build: { outDir: '.test', emptyOutDir: true, target: 'es2022', rollupOptions: { output: { format: 'iife', entryFileNames: 'app.js', inlineDynamicImports: true, assetFileNames: 'app.[ext]' } } },
  plugins: [{ name: 'classic-script', transformIndexHtml: (html: string) => html.replace(/<script type="module" crossorigin/g, '<script defer') }],
});
