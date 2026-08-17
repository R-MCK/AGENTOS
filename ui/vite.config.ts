import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The Tauri preview targets a current WebView with native modulepreload
  // support. Do not ship Vite's fetch-based fallback into this closed-network
  // artifact.
  build: {
    modulePreload: { polyfill: false },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
