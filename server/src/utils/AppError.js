export class AppError extends Error {
  /**
   * @param {number} statusCode HTTP status
   * @param {string} code machine-readable error code (API_CONTRACT §14)
   * @param {string} message display-safe message
   * @param {Array} [details]
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) this.details = details;
    this.isOperational = true;
  }
}

export default AppError;
