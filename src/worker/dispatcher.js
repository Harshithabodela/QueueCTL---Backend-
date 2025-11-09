const { prisma } = require('../db/prisma');
const { logger } = require('../utils/logger');
const config = require('../config');
const { calculateBackoff, createJobLog } = require('../services/jobService');
const { processJob } = require('./processor');

/**
 * Job Dispatcher
 * 
 * Core component that manages job processing across clients.
 * Ensures FIFO ordering per client and prevents concurrent job execution
 * for the same client using PostgreSQL row-level locking.
 * 
 * Key features:
 * - Uses FOR UPDATE SKIP LOCKED for race-free job claiming
 * - Guarantees single in-flight job per client
 * - Implements exponential backoff for retries
 * - Moves jobs to dead-letter queue after max attempts
 */

class Dispatcher {
  constructor() {
    this.isRunning = false;
    this.intervalId = null;
    this.activeJobs = new Set(); // Track in-flight jobs
  }

  /**
   * Starts the dispatcher loop
   * Ticks at configured interval to claim and process jobs
   */
  start() {
    if (this.isRunning) {
      logger.warn('Dispatcher is already running');
      return;
    }

    this.isRunning = true;
    logger.info(
      { intervalMs: config.dispatchIntervalMs },
      'Starting dispatcher'
    );

    // Start the dispatch loop
    this.intervalId = setInterval(() => {
      this.tick().catch((err) => {
        logger.error({ error: err.message, stack: err.stack }, 'Dispatcher tick error');
      });
    }, config.dispatchIntervalMs);
  }

  /**
   * Stops the dispatcher gracefully
   * Waits for in-flight jobs to complete
   */
  async stop() {
    if (!this.isRunning) {
      return;
    }

    logger.info('Stopping dispatcher...');
    this.isRunning = false;

    // Clear interval
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    // Wait for active jobs to complete
    const maxWait = 30000; // 30 seconds
    const startTime = Date.now();

    while (this.activeJobs.size > 0 && Date.now() - startTime < maxWait) {
      logger.info(
        { activeJobs: this.activeJobs.size },
        'Waiting for active jobs to complete...'
      );
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    if (this.activeJobs.size > 0) {
      logger.warn(
        { activeJobs: this.activeJobs.size },
        'Stopped with active jobs still processing'
      );
    } else {
      logger.info('All jobs completed, dispatcher stopped');
    }
  }

  /**
   * Single dispatch tick
   * Attempts to claim and process available jobs up to max concurrency
   */
  async tick() {
    if (!this.isRunning) {
      return;
    }

    // Check if we're at max concurrency
    if (this.activeJobs.size >= config.maxConcurrency) {
      return;
    }

    // Try to claim and process jobs until we hit max concurrency or no jobs available
    const slotsAvailable = config.maxConcurrency - this.activeJobs.size;

    for (let i = 0; i < slotsAvailable; i++) {
      const job = await this.claimNextJob();

      if (!job) {
        break; // No more jobs available
      }

      // Process job asynchronously without blocking
      this.processJobAsync(job);
    }
  }

  /**
   * Claims the next available job using SKIP LOCKED
   * 
   * This SQL ensures:
   * 1. Only clients with no running jobs are eligible
   * 2. Jobs are selected in priority DESC, FIFO order
   * 3. Row-level locking prevents race conditions
   * 4. SKIP LOCKED allows other workers to claim different jobs
   * 
   * @returns {Promise<Object|null>} Claimed job or null if none available
   */
  async claimNextJob() {
    try {
      // Use raw SQL for atomic claim with SKIP LOCKED
      const result = await prisma.$queryRaw`
        WITH runnable_clients AS (
          SELECT c.id
          FROM "Client" c
          WHERE NOT EXISTS (
            SELECT 1 FROM "Job" j 
            WHERE j."clientId" = c.id AND j.status = 'running'
          )
        )
        UPDATE "Job" j
        SET status = 'running', "updatedAt" = now()
        WHERE j.id = (
          SELECT j2.id
          FROM "Job" j2
          JOIN runnable_clients rc ON rc.id = j2."clientId"
          WHERE j2.status = 'queued' AND j2."runAt" <= now()
          ORDER BY j2.priority DESC, j2."createdAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        RETURNING *;
      `;

      if (result.length === 0) {
        return null;
      }

      const job = result[0];
      logger.info(
        { jobId: job.id, clientId: job.clientId, priority: job.priority },
        'Job claimed'
      );

      await createJobLog(job.id, 'info', 'Job claimed by dispatcher');

      return job;
    } catch (error) {
      logger.error({ error: error.message }, 'Error claiming job');
      return null;
    }
  }

  /**
   * Processes a job asynchronously
   * Handles success, failure, and retry logic
   * 
   * @param {Object} job - Job to process
   */
  async processJobAsync(job) {
    this.activeJobs.add(job.id);

    try {
      // Process the job
      await processJob(job);

      // Mark as succeeded
      await this.handleJobSuccess(job);
    } catch (error) {
      // Handle job failure
      await this.handleJobFailure(job, error);
    } finally {
      this.activeJobs.delete(job.id);
    }
  }

  /**
   * Handles successful job completion
   * @param {Object} job - Completed job
   */
  async handleJobSuccess(job) {
    try {
      await prisma.job.update({
        where: { id: job.id },
        data: {
          status: 'succeeded',
          lastError: null,
        },
      });

      await createJobLog(job.id, 'info', 'Job completed successfully');

      logger.info({ jobId: job.id, clientId: job.clientId }, 'Job succeeded');
    } catch (error) {
      logger.error(
        { jobId: job.id, error: error.message },
        'Error updating job success status'
      );
    }
  }

  /**
   * Handles job failure with retry logic
   * Implements exponential backoff and dead-letter queue
   * 
   * @param {Object} job - Failed job
   * @param {Error} error - Error that caused failure
   */
  async handleJobFailure(job, error) {
    try {
      const newAttempts = job.attempts + 1;
      const errorMessage = error.message || 'Unknown error';

      // Check if we should retry or move to dead-letter queue
      if (newAttempts >= job.maxAttempts) {
        // Move to dead-letter queue
        await prisma.job.update({
          where: { id: job.id },
          data: {
            status: 'dead',
            attempts: newAttempts,
            lastError: errorMessage,
          },
        });

        await createJobLog(
          job.id,
          'error',
          'Job moved to dead-letter queue after max attempts',
          { attempts: newAttempts, maxAttempts: job.maxAttempts, error: errorMessage }
        );

        logger.warn(
          { jobId: job.id, attempts: newAttempts, error: errorMessage },
          'Job moved to dead-letter queue'
        );
      } else {
        // Calculate backoff and retry
        const backoffMs = calculateBackoff(newAttempts);
        const nextRunAt = new Date(Date.now() + backoffMs);

        await prisma.job.update({
          where: { id: job.id },
          data: {
            status: 'queued',
            attempts: newAttempts,
            runAt: nextRunAt,
            lastError: errorMessage,
          },
        });

        await createJobLog(
          job.id,
          'error',
          `Job failed, will retry in ${Math.round(backoffMs / 1000)}s`,
          { attempts: newAttempts, maxAttempts: job.maxAttempts, error: errorMessage }
        );

        logger.info(
          {
            jobId: job.id,
            attempts: newAttempts,
            nextRunAt,
            backoffMs,
            error: errorMessage,
          },
          'Job failed, scheduled for retry'
        );
      }
    } catch (error) {
      logger.error(
        { jobId: job.id, error: error.message },
        'Error handling job failure'
      );
    }
  }

  /**
   * Gets current dispatcher status
   * @returns {Object} Status information
   */
  getStatus() {
    return {
      isRunning: this.isRunning,
      activeJobs: this.activeJobs.size,
      maxConcurrency: config.maxConcurrency,
    };
  }
}

// Singleton instance
const dispatcher = new Dispatcher();

module.exports = dispatcher;
