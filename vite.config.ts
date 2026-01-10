
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  root: '.', 
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
      // Redirect any legacy src/ imports to root to fix broken links
      'src': path.resolve(__dirname, './') 
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
})
