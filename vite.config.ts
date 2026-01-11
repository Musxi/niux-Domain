import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  root: '.', // Ensure root is current directory
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'), // Map @ to root
      // Fallback aliases in case some imports use src/
      'src': path.resolve(__dirname, './') 
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
})