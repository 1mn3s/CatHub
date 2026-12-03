// Shared by the server and UI so a valid long reply is never rejected by one side.
export const MAX_RESPONSE = 64_000
export const MAX_DEEP_RESEARCH_RESPONSE = 128_000
export const MAX_GENERATION_MS = 30 * 60_000
export const MAX_STREAM_FRAME = 512_000
export const responseLimit = (deepResearch?: boolean) =>
  deepResearch ? MAX_DEEP_RESEARCH_RESPONSE : MAX_RESPONSE
