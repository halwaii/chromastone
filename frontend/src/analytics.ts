import type { Tool } from './tools'

const origin = 'https://chromastone-production.up.railway.app'
const hostname = new URL(origin).hostname
const endpoint = 'https://gateway.umami.is/api/send'
const website = '09d7654f-f37b-473a-b709-3dd75890d51e'
const toolEvents = {
  'webhook-inspector': 'webhook_open',
  'json-studio': 'json_open',
  'jwt-debugger': 'jwt_open',
  'encoding-toolkit': 'encoding_open',
  'regex-playground': 'regex_open',
  'cron-builder': 'cron_open',
  'api-runner': 'api_runner_open',
  'sql-playground': 'sql_open',
} as const satisfies Record<Tool['id'], string>

let landingRecorded = false
let previousTool: Tool['id'] | undefined

export async function recordView(tool: Tool | undefined) {
  if (!import.meta.env.PROD || window.location.origin !== origin || window.location.pathname !== '/') return

  try {
    if (
      navigator.doNotTrack === '1' || navigator.doNotTrack === 'yes' ||
      ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true) ||
      localStorage.getItem('umami.disabled')
    ) return

    const name = tool?.availability === 'Available' ? toolEvents[tool.id] : undefined
    const shouldSend = tool === undefined ? !landingRecorded : name && previousTool !== tool.id
    previousTool = name ? tool?.id : undefined
    if (!shouldSend) return
    if (tool === undefined) landingRecorded = true

    await fetch(endpoint, {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-Umami-Website-Id': website,
        'X-Umami-Hostname': hostname,
      },
      body: JSON.stringify({
        type: 'event',
        payload: { website, hostname, url: origin + '/', name },
      }),
    })
  } catch {
    // Unavailable storage or a blocked collector must not affect the workspace.
  }
}
