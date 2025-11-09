const { logger } = require('../utils/logger');
const { AppError } = require('../utils/errors');

/**
 * Global error handling middleware
 * Catches all errors thrown in the application and returns standardized responses
 * Logs operational and programming errors appropriately
 * 
 * @param {Error} err - Error object
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
function errorHandler(err, req, res, next) {
  // Default to 500 internal server error
  let statusCode = 500;
  let message = 'Internal server error';
  let details = null;

  // Handle known operational errors (AppError and subclasses)
  if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    details = err.details;

    // Log operational errors at appropriate level
    logger.warn(
      {
        requestId: req.requestId,
        error: message,
        details,
        url: req.url,
        method: req.method,
      },
      'Operational error'
    );
  } else {
    // Log unexpected errors with full stack trace
    logger.error(
      {
        requestId: req.requestId,
        error: err.message,
        stack: err.stack,
        url: req.url,
        method: req.method,
      },
      'Unexpected error'
    );
  }

  // Don't leak error details in production for programming errors
  if (statusCode === 500 && process.env.NODE_ENV === 'production') {
    message = 'Internal server error';
    details = null;
  }

  // Send error response
  res.status(statusCode).json({
    error: {
      message,
      statusCode,
      details,
      requestId: req.requestId,
    },
  });
}

module.exports = errorHandler;
