import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

// Site vitrine public de Havria. Application distincte de apps/web (l'espace
// connecté) : aucun code ni cookie partagé. Les pages sont pré-générées en
// HTML (scripts/prerender.mjs) pour le référencement, puis React prend le relais.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // « @/components/ui/… » comme dans un projet shadcn (voir tsconfig.app.json)
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5174 },
  preview: { port: 4174 },
})
