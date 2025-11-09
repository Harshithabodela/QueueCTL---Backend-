require('dotenv').config();

/**
 * Application configuration loaded from environment variables
 * Provides centralized access to all configuration values
 */
const config = {
  // Server configuration
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // Database
  databaseUrl: process.env.DATABASE_URL,
  
  // Dispatcher configuration
  dispatchIntervalMs: parseInt(process.env.DISPATCH_INTERVAL_MS, 10) || 300,
  backoffBaseMs: parseInt(process.env.BACKOFF_BASE_MS, 10) || 1000,
  maxConcurrency: parseInt(process.env.MAX_CONCURRENCY, 10) || 10,
  
  // Job processing simulation
  processMinDelayMs: parseInt(process.env.PROCESS_MIN_DELAY_MS, 10) || 1000,
  processMaxDelayMs: parseInt(process.env.PROCESS_MAX_DELAY_MS, 10) || 3000,
  processFailureRate: parseFloat(process.env.PROCESS_FAILURE_RATE) || 0.2,
  
  // Logging
  logLevel: process.env.LOG_LEVEL || 'info',
  
  // Security
  jwtSecret: process.env.JWT_SECRET || 'default-secret-change-in-production',
};

module.exports = config;
