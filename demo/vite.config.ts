import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { fs: { allow: ['..'] } },
  build: { outDir: '../demo-dist', emptyOutDir: true },
});
