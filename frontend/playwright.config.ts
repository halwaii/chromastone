import { defineConfig } from '@playwright/test'

const frontend = 'http://127.0.0.1:15174'
const backend = 'http://127.0.0.1:18082'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: frontend,
    browserName: 'chromium',
    launchOptions: { executablePath },
  },
  webServer: [
    {
      command: 'go run ./cmd/server',
      cwd: '../backend',
      url: `${backend}/health`,
      env: { CHROMASTONE_ADDR: '127.0.0.1:18082' },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 15174 --strictPort',
      url: frontend,
      env: { CHROMASTONE_PROXY_TARGET: backend },
    },
  ],
})
