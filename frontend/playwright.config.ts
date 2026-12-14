import { defineConfig } from '@playwright/test'

const frontend = 'http://127.0.0.1:15174'
const backend = 'http://127.0.0.1:18082'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
const production = process.env.PLAYWRIGHT_PRODUCTION === '1'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    baseURL: production ? backend : frontend,
    browserName: 'chromium',
    launchOptions: { executablePath },
  },
  webServer: [
    {
      command: 'go run ./cmd/server',
      cwd: '../backend',
      url: `${backend}/health`,
      env: {
        CHROMASTONE_ADDR: '127.0.0.1:18082',
        CHROMASTONE_STATIC_DIR: production ? '../frontend/dist' : '',
        CHROMASTONE_RUNNER_ENABLED: 'false',
        CHROMASTONE_AUTH_ENABLED: 'false',
      },
    },
    ...(production ? [] : [{
      command: 'npm run dev -- --host 127.0.0.1 --port 15174 --strictPort --bypass-lock',
      url: frontend,
      env: { CHROMASTONE_PROXY_TARGET: backend },
    }]),
  ],
})
