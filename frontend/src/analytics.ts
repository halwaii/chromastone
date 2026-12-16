import type { Tool } from './tools'

const origin = 'https://chromastone.site'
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

let previousPath: string | undefined
let toolOpenRecorded = false

export function recordView(tool: Tool | undefined) {
  if (!import.meta.env.PROD || window.location.origin !== origin || window.location.pathname !== '/') return

  // Use the resolved tool ID so query strings and arbitrary fragments never reach Umami.
  const path = tool ? `/workspace/${tool.id}` : '/'
  const changed = path !== previousPath
  if (changed) {
    previousPath = path
    toolOpenRecorded = false
  }

  try {
    if (
      navigator.doNotTrack === '1' || navigator.doNotTrack === 'yes' ||
      ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true) ||
      localStorage.getItem('umami.disabled')
    ) return

    if (changed) void sendEvent(path)
    if (tool?.availability === 'Available' && !toolOpenRecorded) {
      toolOpenRecorded = true
      void sendEvent(path, toolEvents[tool.id])
    }
  } catch {
    // If the opt-out preference cannot be read, skip analytics.
  }
}

async function sendEvent(path: string, name?: string) {
  try {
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
        payload: { website, hostname, url: path, name },
      }),
    })
  } catch {
    // Best-effort delivery. Retrying could duplicate an event already accepted by Umami.
  }
}
