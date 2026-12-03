/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

export default defineConfig({
  // Rutas relativas: permite publicar en GitHub Pages o cualquier subcarpeta
  base: './',
  plugins: [react(), tailwindcss()],
  // Para "Copiar diagnóstico": qué versión de la página tiene el usuario
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  build: {
    // three.js + drei van aparte (CarScene, ~1 MB, carga diferida); el resto ~0.7 MB
    chunkSizeWarningLimit: 1100,
  },
  test: {
    environment: 'node',
  },
})
