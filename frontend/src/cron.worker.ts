import { buildCronPreview } from './cron-preview'
import type { CronJob } from './cron'

self.addEventListener('message', (event: MessageEvent<CronJob>) => {
  self.postMessage(buildCronPreview(event.data))
})
