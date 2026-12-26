import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    // `@/components/...` imports, same as `paths` in tsconfig (shadcn/ui expects it)
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    proxy: {
      // Every API call stays on the frontend's origin in development. In
      // production only /api/auth is rewritten (so the refresh cookie is
      // first-party); other calls go to VITE_API_URL directly.
      '/api': 'http://localhost:3000',
      // The live feed. In production the browser connects to the backend
      // directly (VITE_WS_URL), because Vercel rewrites cannot carry a WebSocket.
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
})
