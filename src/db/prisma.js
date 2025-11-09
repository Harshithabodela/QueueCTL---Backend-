const { PrismaClient } = require('@prisma/client');
const { logger } = require('../utils/logger');

/**
 * Prisma Client instance with logging configuration
 * Provides database access throughout the application
 */
const prisma = new PrismaClient({
  log: [
    { emit: 'event', level: 'query' },
    { emit: 'event', level: 'error' },
    { emit: 'event', level: 'warn' },
  ],
});

// Log database queries in development
if (process.env.NODE_ENV === 'development') {
  prisma.$on('query', (e) => {
    logger.debug({ query: e.query, duration: e.duration }, 'Database query');
  });
}

// Log database errors
prisma.$on('error', (e) => {
  logger.error({ target: e.target, message: e.message }, 'Database error');
});

// Log database warnings
prisma.$on('warn', (e) => {
  logger.warn({ target: e.target, message: e.message }, 'Database warning');
});

/**
 * Gracefully disconnect from database
 */
async function disconnectPrisma() {
  await prisma.$disconnect();
  logger.info('Disconnected from database');
}

module.exports = {
  prisma,
  disconnectPrisma,
};
