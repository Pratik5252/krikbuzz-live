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
  server: {
    proxy: {
      // Same as the Vercel rewrite (D28): auth calls stay on the frontend's
      // origin so the httpOnly refresh cookie is first-party.
      '/api/auth': 'http://localhost:3000',
    },
  },
})
