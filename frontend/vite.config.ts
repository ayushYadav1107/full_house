import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // the website lives in a folder: /migration_rehearsal/
  plugins: [react(), tailwindcss()],
  // The first browsers with light-dark(). For older ones it is rewritten, which turns the dark parts of a light page light.
  build: { cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'] },
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
})
