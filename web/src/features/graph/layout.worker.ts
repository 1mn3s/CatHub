import { computeForceLayout } from './forceLayout'
import type { GraphPayload } from './forceLayout'

// Keep the quadratic force simulation away from input and painting.
self.onmessage = ({ data }: MessageEvent<GraphPayload>) => {
  self.postMessage(computeForceLayout(data.nodes, data.edges, 960, 620))
}
