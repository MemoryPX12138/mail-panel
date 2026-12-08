export class AppError extends Error {
  constructor(message, status = 400, code = '', params = null) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

export function assert(cond, message, status = 400) {
  if (!cond) throw new AppError(message, status);
}
