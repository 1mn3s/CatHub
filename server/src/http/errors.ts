export class AppError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 423 | 429 | 502 | 503,
    readonly details?: Record<string, unknown>
  ) {
    super(message)
  }
}
