import { computeForceLayout } from './forceLayout'
import type { GraphPayload } from './forceLayout'

type LayoutRequest = GraphPayload & { jobId?: number }

// Keep the quadratic force simulation away from input and painting.
self.onmessage = ({ data }: MessageEvent<LayoutRequest>) => {
  const nodes = computeForceLayout(data.nodes, data.edges, 960, 620)
  if (typeof data.jobId === 'number') {
    self.postMessage({ jobId: data.jobId, nodes })
  } else {
    self.postMessage(nodes)
  }
}
