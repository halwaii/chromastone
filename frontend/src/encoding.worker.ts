import { runEncodingJob } from './encoding'
import type { EncodingJob } from './encoding'

self.addEventListener('message', async (event: MessageEvent<EncodingJob>) => {
  self.postMessage(await runEncodingJob(event.data))
})
