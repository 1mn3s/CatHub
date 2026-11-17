export class AppError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 404 | 409 | 413 | 429
  ) {
    super(message)
  }
}
