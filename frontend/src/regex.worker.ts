import { runRegexJob } from './regex-engine'
import type { RegexJob } from './regex-model'

self.addEventListener('message', (event: MessageEvent<RegexJob>) => {
  self.postMessage(runRegexJob(event.data))
})
