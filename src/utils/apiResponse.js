// Every response has the same shape: { success, message, data, meta? }
class ApiError extends Error {
  constructor(statusCode, message, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true; // an "expected" error (not a bug)
  }
}

function sendSuccess(res, data = null, message = 'OK', statusCode = 200, meta = null) {
  const body = { success: true, message, data };
  if (meta) body.meta = meta; // e.g. pagination info
  return res.status(statusCode).json(body);
}

module.exports = { ApiError, sendSuccess };
