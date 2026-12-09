import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

const require = createRequire(import.meta.url)

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  resolve: {
    alias: {
      '@dictionary-pt': dirname(require.resolve('dictionary-pt')),
      '@dictionary-en': dirname(require.resolve('dictionary-en'))
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } }
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/')
          if (!normalized.includes('/node_modules/')) return
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)) return 'react-vendor'
          if (/\/node_modules\/(@tiptap\/|prosemirror-|lowlight\/|highlight\.js\/)/.test(normalized))
            return 'tiptap-vendor'
          if (/\/node_modules\/katex\//.test(normalized)) return 'katex-vendor'
          if (/\/node_modules\/lucide-react\//.test(normalized)) return 'lucide-vendor'
        }
      }
    }
  }
})
