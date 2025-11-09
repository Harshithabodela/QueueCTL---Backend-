const pino = require('pino');
const config = require('../config');

/**
 * Creates and configures the application logger using Pino
 * Provides structured logging with request IDs for tracing
 */
const logger = pino({
  level: config.logLevel,
  transport:
    config.nodeEnv === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
  base: {
    env: config.nodeEnv,
  },
});

/**
 * Creates a child logger with additional context
 * @param {Object} bindings - Additional context to bind to logger
 * @returns {Object} Child logger instance
 */
function createChildLogger(bindings) {
  return logger.child(bindings);
}

module.exports = {
  logger,
  createChildLogger,
};
