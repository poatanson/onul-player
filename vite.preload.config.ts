import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// sandbox preload는 require('electron')만 쓸 수 있으므로 CJS 파일 하나로 묶는다.
export default defineConfig({
  build: {
    ssr: resolve(import.meta.dirname, 'src/preload/index.ts'),
    outDir: resolve(import.meta.dirname, 'dist/preload'),
    emptyOutDir: true,
    target: 'chrome140',
    minify: false,
    rolldownOptions: {
      external: ['electron'],
      output: { format: 'cjs', entryFileNames: 'index.cjs' },
    },
  },
  ssr: { noExternal: true },
});
