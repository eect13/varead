import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Strips the unused 20.6 MB ONNX Runtime WebGPU/JSEP WASM binary from dist/assets/.
 * Kokoro runs on WASM q8 via its cached Transformers.js runtime, and Piper uses the
 * standard `ort-wasm-simd-threaded-*.wasm` binary.
 */
function pruneUnusedOrtJsepWasm(): Plugin {
  return {
    name: 'varead-prune-unused-ort-jsep-wasm',
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/ort-wasm-simd-threaded\.jsep.*\.wasm$/i.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), pruneUnusedOrtJsepWasm()],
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
