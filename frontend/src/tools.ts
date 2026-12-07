import { Braces, Fingerprint, Terminal, Webhook } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

type ToolId = 'webhook-inspector' | 'json-studio' | 'jwt-debugger' | 'api-runner'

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
    availability: 'Coming Soon',
  },
  {
    id: 'jwt-debugger',
    name: 'JWT Debugger',
    description: 'Decode tokens and inspect their claims.',
    icon: Fingerprint,
    availability: 'Coming Soon',
  },
  {
    id: 'api-runner',
    name: 'API Runner',
    description: 'Send HTTP requests and inspect responses.',
    icon: Terminal,
    availability: 'Coming Soon',
  },
]

export function toolHref(id: ToolId) {
  return `#/workspace/${id}`
}

export function toolFromHash(hash: string) {
  return tools.find((tool) => toolHref(tool.id) === hash)
}
