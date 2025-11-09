const app = require('./app');
const config = require('./config');
const { logger } = require('./utils/logger');
const { disconnectPrisma } = require('./db/prisma');
const dispatcher = require('./worker/dispatcher');

/**
 * Server entry point
 * Starts HTTP server and job dispatcher
 * Handles graceful shutdown
 */

let server;

/**
 * Starts the HTTP server
 */
function startServer() {
  server = app.listen(config.port, () => {
    logger.info(
      {
        port: config.port,
        env: config.nodeEnv,
      },
      'Server started'
    );
    logger.info(`API Documentation available at http://localhost:${config.port}/docs`);
  });
}

/**
 * Graceful shutdown handler
 * Stops dispatcher, closes server, and disconnects database
 */
async function gracefulShutdown(signal) {
  logger.info({ signal }, 'Received shutdown signal, starting graceful shutdown...');

  // Stop accepting new requests
  if (server) {
    server.close(() => {
      logger.info('HTTP server closed');
    });
  }

  // Stop dispatcher and wait for active jobs
  await dispatcher.stop();

  // Disconnect from database
  await disconnectPrisma();

  logger.info('Graceful shutdown completed');
  process.exit(0);
}

/**
 * Register shutdown handlers
 */
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

/**
 * Unhandled rejection handler
 */
process.on('unhandledRejection', (reason, promise) => {
  logger.error(
    {
      reason,
      promise,
    },
    'Unhandled Promise Rejection'
  );
});

/**
 * Uncaught exception handler
 */
process.on('uncaughtException', (error) => {
  logger.error(
    {
      error: error.message,
      stack: error.stack,
    },
    'Uncaught Exception'
  );
  process.exit(1);
});

/**
 * Initialize application
 */
async function init() {
  try {
    // Start HTTP server
    startServer();

    // Start job dispatcher
    dispatcher.start();

    logger.info('Application initialized successfully');
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to initialize application');
    process.exit(1);
  }
}

// Start the application
init();

module.exports = { server };
