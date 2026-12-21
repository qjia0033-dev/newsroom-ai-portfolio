import { defineConfig } from 'vite'

const proxy = { '/api': process.env.FIELDKIT_API || 'http://127.0.0.1:18741' }
export default defineConfig({
  base: './',
  server: {proxy},
  preview: {proxy}
})
