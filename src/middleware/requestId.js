const { randomUUID } = require('crypto');

/**
 * Request ID middleware
 * Generates a unique ID for each request to enable tracing across logs
 * Attaches the ID to the request object and response headers
 * 
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
function requestIdMiddleware(req, res, next) {
  // Use existing x-request-id from client or generate new one
  const requestId = req.headers['x-request-id'] || randomUUID();
  
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  
  next();
}

module.exports = requestIdMiddleware;
