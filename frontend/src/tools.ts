import { Binary, Braces, CalendarClock, Database, Fingerprint, Regex, Terminal, Webhook } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

type ToolId = 'webhook-inspector' | 'json-studio' | 'jwt-debugger' | 'encoding-toolkit' | 'regex-playground' | 'cron-builder' | 'api-runner' | 'sql-playground'

export const sqlPlaygroundEnabled = import.meta.env.DEV ? import.meta.env.VITE_SQL_PLAYGROUND_ENABLED !== 'false' :
  import.meta.env.VITE_SQL_PLAYGROUND_ENABLED === 'true'
export const directRunnerEnabled = import.meta.env.VITE_API_RUNNER_DIRECT_ENABLED !== 'false'

export interface Tool {
  id: ToolId
  name: string
  description: string
  icon: LucideIcon
  availability: 'Available' | 'Coming Soon'
}

export const tools: Tool[] = [
  {
    id: 'webhook-inspector',
    name: 'Webhook Inspector',
    description: 'Inspect incoming requests, headers, and payloads.',
    icon: Webhook,
    availability: 'Available',
  },
  {
    id: 'json-studio',
    name: 'JSON Studio',
    description: 'Format, validate, and compare JSON.',
    icon: Braces,
    availability: 'Available',
  },
  {
    id: 'jwt-debugger',
    name: 'JWT Debugger',
    description: 'Decode tokens and inspect their claims.',
    icon: Fingerprint,
    availability: 'Available',
  },
  {
    id: 'encoding-toolkit',
    name: 'Encoding Toolkit',
    description: 'Convert text and generate SHA digests.',
    icon: Binary,
    availability: 'Available',
  },
  {
    id: 'regex-playground',
    name: 'Regex Playground',
    description: 'Test patterns, inspect matches, and preview replacements.',
    icon: Regex,
    availability: 'Available',
  },
  {
    id: 'cron-builder',
    name: 'Cron Builder',
    description: 'Build cron expressions and preview upcoming runs.',
    icon: CalendarClock,
    availability: 'Available',
  },
  {
    id: 'api-runner',
    name: 'API Runner',
    description: 'Send HTTP requests and inspect responses.',
    icon: Terminal,
    availability: 'Coming Soon',
  },
  {
    id: 'sql-playground',
    name: 'SQL Playground',
    description: 'Write SQL queries, explore databases, and inspect results directly in your browser.',
    icon: Database,
    availability: sqlPlaygroundEnabled ? 'Available' : 'Coming Soon',
  },
]

export function toolHref(id: ToolId) {
  return `#/workspace/${id}`
}

const betaTools = tools.map((tool): Tool => tool.id === 'api-runner' ? { ...tool, availability: 'Available' } : tool)

export function toolsFor(runnerEnabled: boolean) {
  return runnerEnabled || directRunnerEnabled ? betaTools : tools
}

export function toolFromHash(hash: string, runnerEnabled: boolean) {
  const route = hash === '#/workspace/' ? toolHref('webhook-inspector') : hash
  return toolsFor(runnerEnabled).find((tool) => toolHref(tool.id) === route)
}
