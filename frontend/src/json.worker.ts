import { runJsonJob } from './json-engine'
import type { JsonJob } from './json-engine'

self.addEventListener('message', (event: MessageEvent<JsonJob>) => {
  self.postMessage(runJsonJob(event.data))
})
