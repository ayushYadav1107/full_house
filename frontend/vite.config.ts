import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // the website lives in a folder: /migration_rehearsal/
  plugins: [react(), tailwindcss()],
  // The first browsers with light-dark(). For older ones it is rewritten, which turns the dark parts of a light page light.
  build: { cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'] },
  worker: { format: 'es' }, // PostgreSQL loads its own files, relative to its module
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        // If the server crashes, hang up on the browser too. Otherwise it keeps waiting for a rehearsal that is gone.
        configure: (proxy) => proxy.on('proxyRes', (answer, _, response) => answer.on('close', () => answer.complete || response.destroy())),
      },
    },
  },
})
