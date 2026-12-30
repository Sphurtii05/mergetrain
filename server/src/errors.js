export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(error, _req, res, _next) {
  if (res.headersSent) return;
  if (error?.code === 11000) {
    return res.status(409).json({ error: "Email is already registered" });
  }
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500;
  const message = status === 500 ? "Internal server error" : error.message;
  return res.status(status).json({ error: message });
}
