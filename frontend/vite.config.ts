import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'CHROMASTONE_')
  const target = env.CHROMASTONE_PROXY_TARGET || 'http://127.0.0.1:8080'

  return {
    plugins: [react(), tailwindcss()],
    optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
    worker: { format: 'es' },
    build: {
      rolldownOptions: {
        input: [
          fileURLToPath(new URL('./index.html', import.meta.url)),
          fileURLToPath(new URL('./privacy.html', import.meta.url)),
        ],
      },
    },
    server: {
      proxy: {
        '^/health(?:$|\\?)': target,
        '^/api(?:/|$)': target,
        '^/webhooks/': target,
      },
    },
  }
})
