/**
 * Wraps async route handlers to catch errors and pass to error middleware
 * Eliminates need for try-catch in every async route handler
 * 
 * @param {Function} fn - Async function to wrap
 * @returns {Function} Express middleware function
 */
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
