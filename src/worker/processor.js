const config = require('../config');
const { logger } = require('../utils/logger');

/**
 * Job processor
 * 
 * Simulates job processing with configurable delay and failure rate
 * In production, this would contain actual business logic for processing jobs
 */

/**
 * Processes a job
 * 
 * Simulates work by sleeping for a random duration and randomly failing
 * based on configured failure rate
 * 
 * @param {Object} job - Job to process
 * @returns {Promise<void>}
 * @throws {Error} If job processing fails
 */
async function processJob(job) {
  const startTime = Date.now();

  logger.info(
    { jobId: job.id, clientId: job.clientId, payload: job.payload },
    'Processing job'
  );

  // Simulate processing time
  const processingTime = getRandomDelay();
  await sleep(processingTime);

  // Simulate random failures
  const shouldFail = Math.random() < config.processFailureRate;

  if (shouldFail) {
    const errorMessage = 'Simulated processing failure';
    logger.warn({ jobId: job.id, error: errorMessage }, 'Job processing failed');
    throw new Error(errorMessage);
  }

  const duration = Date.now() - startTime;
  logger.info(
    { jobId: job.id, clientId: job.clientId, durationMs: duration },
    'Job processing completed'
  );
}

/**
 * Gets a random delay between min and max processing time
 * @returns {number} Random delay in milliseconds
 */
function getRandomDelay() {
  const min = config.processMinDelayMs;
  const max = config.processMaxDelayMs;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Sleeps for specified duration
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  processJob,
};
