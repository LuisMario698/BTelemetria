/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Rutas relativas: permite publicar en GitHub Pages o cualquier subcarpeta
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    // three.js + drei van aparte (CarScene, ~1 MB, carga diferida); el resto ~0.7 MB
    chunkSizeWarningLimit: 1100,
  },
  test: {
    environment: 'node',
  },
})
