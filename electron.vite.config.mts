import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: { build: { rollupOptions: { external: ['zod'] } } },
  preload: {},
  renderer: {
    server: {
      host: '127.0.0.1',
      fs: { allow: [resolve('src'), resolve('prototype/assets'), resolve('node_modules')] },
    },
    plugins: [
      react(),
      tailwind(),
      {
        name: 'allow-local-react-refresh',
        apply: 'serve',
        transformIndexHtml: (html) =>
          html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';"),
      },
    ],
  },
})
