import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Eliminates the harmless Vite "Module 'stream' has been externalized" warning from sax
      stream: path.resolve(rootDir, 'src/platform/streamShim.ts'),
    },
  },
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // Prevent Windows EBUSY crashes when Cargo compiles inside src-tauri/target
      ignored: ['**/src-tauri/**'],
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: [
      'pdfjs-dist',
      '@mintplex-labs/piper-tts-web',
      'kokoro-js',
      '@huggingface/transformers',
      'onnxruntime-web',
    ],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2400,
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'EVAL' && warning.id?.includes('onnxruntime-web')) {
          return;
        }
        warn(warning);
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'react';
          }
          if (id.includes('node_modules/pdfjs-dist/')) {
            return 'pdfjs';
          }
          if (
            id.includes('node_modules/jszip/') ||
            id.includes('node_modules/marked/') ||
            id.includes('node_modules/dompurify/')
          ) {
            return 'parsers';
          }
          return undefined;
        },
      },
    },
  },
});
