const { prisma } = require('../db/prisma');
const { NotFoundError, ConflictError, BadRequestError } = require('../utils/errors');
const { logger } = require('../utils/logger');
const config = require('../config');

/**
 * Job service layer
 * Encapsulates all business logic for job management
 */

/**
 * Enqueues a new job for a client with idempotency support
 * @param {string} clientId - Client ID
 * @param {Object} jobData - Job data (payload, priority, runAt, maxAttempts, idempotencyKey)
 * @returns {Promise<Object>} Created job
 */
async function enqueueJob(clientId, jobData) {
  const { payload, priority, runAt, maxAttempts, idempotencyKey } = jobData;

  // Check for idempotency
  if (idempotencyKey) {
    const existingJob = await prisma.job.findFirst({
      where: {
        clientId,
        idempotencyKey,
      },
    });

    if (existingJob) {
      logger.info(
        { jobId: existingJob.id, idempotencyKey },
        'Job already exists with idempotency key'
      );
      return existingJob;
    }
  }

  // Parse runAt if provided
  const parsedRunAt = runAt ? new Date(runAt) : new Date();

  // Create the job
  const job = await prisma.job.create({
    data: {
      clientId,
      payload,
      priority: priority || 0,
      runAt: parsedRunAt,
      maxAttempts: maxAttempts || 3,
      idempotencyKey,
      status: 'queued',
    },
    include: {
      client: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  // Log job creation
  await createJobLog(job.id, 'info', 'Job enqueued', { priority: job.priority });

  logger.info({ jobId: job.id, clientId, priority: job.priority }, 'Job enqueued');

  return job;
}

/**
 * Acknowledges a job as succeeded or failed
 * @param {string} jobId - Job ID
 * @param {string} clientId - Client ID (for authorization)
 * @param {string} status - 'succeeded' or 'failed'
 * @param {string} error - Error message (if failed)
 * @returns {Promise<Object>} Updated job
 */
async function acknowledgeJob(jobId, clientId, status, error = null) {
  // Fetch the job
  const job = await prisma.job.findUnique({
    where: { id: jobId },
  });

  if (!job) {
    throw new NotFoundError('Job not found');
  }

  // Verify ownership
  if (job.clientId !== clientId) {
    throw new NotFoundError('Job not found');
  }

  // Validate current status
  if (job.status !== 'running') {
    throw new BadRequestError('Job must be in running state to acknowledge');
  }

  // Update job status
  const updatedJob = await prisma.job.update({
    where: { id: jobId },
    data: {
      status,
      lastError: status === 'failed' ? error : null,
    },
  });

  // Log acknowledgment
  const logMessage = status === 'succeeded' ? 'Job completed successfully' : 'Job failed';
  await createJobLog(jobId, status === 'failed' ? 'error' : 'info', logMessage, {
    error: error || undefined,
  });

  logger.info({ jobId, status }, 'Job acknowledged');

  return updatedJob;
}

/**
 * Lists jobs for a client with optional filters
 * @param {string} clientId - Client ID
 * @param {Object} filters - Filter options (status, limit, cursor)
 * @returns {Promise<Object>} Jobs list with pagination
 */
async function listJobs(clientId, filters = {}) {
  const { status, limit = 20, cursor } = filters;

  const where = {
    clientId,
    ...(status && { status }),
  };

  // Build cursor for pagination
  const cursorObj = cursor ? { id: cursor } : undefined;

  const jobs = await prisma.job.findMany({
    where,
    take: limit + 1, // Fetch one extra to determine if there are more results
    ...(cursorObj && { skip: 1, cursor: cursorObj }),
    orderBy: [{ createdAt: 'desc' }],
  });

  // Determine if there's a next page
  const hasMore = jobs.length > limit;
  const results = hasMore ? jobs.slice(0, limit) : jobs;
  const nextCursor = hasMore ? results[results.length - 1].id : null;

  return {
    jobs: results,
    pagination: {
      nextCursor,
      hasMore,
    },
  };
}

/**
 * Gets a single job by ID
 * @param {string} jobId - Job ID
 * @param {string} clientId - Client ID (for authorization)
 * @returns {Promise<Object>} Job with logs
 */
async function getJob(jobId, clientId) {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: {
      logs: {
        orderBy: { createdAt: 'desc' },
        take: 50,
      },
      client: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!job || job.clientId !== clientId) {
    throw new NotFoundError('Job not found');
  }

  return job;
}

/**
 * Retries a failed or dead job
 * @param {string} jobId - Job ID
 * @param {string} clientId - Client ID (for authorization)
 * @param {string} runAt - Optional scheduled run time
 * @returns {Promise<Object>} Updated job
 */
async function retryJob(jobId, clientId, runAt = null) {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
  });

  if (!job || job.clientId !== clientId) {
    throw new NotFoundError('Job not found');
  }

  if (!['failed', 'dead'].includes(job.status)) {
    throw new BadRequestError('Only failed or dead jobs can be retried');
  }

  // Reset job for retry
  const parsedRunAt = runAt ? new Date(runAt) : new Date();
  const updatedJob = await prisma.job.update({
    where: { id: jobId },
    data: {
      status: 'queued',
      attempts: 0,
      runAt: parsedRunAt,
      lastError: null,
    },
  });

  await createJobLog(jobId, 'info', 'Job manually retried');

  logger.info({ jobId }, 'Job manually retried');

  return updatedJob;
}

/**
 * Gets metrics for a client
 * @param {string} clientId - Client ID
 * @returns {Promise<Object>} Metrics object
 */
async function getClientMetrics(clientId) {
  // Count jobs by status
  const statusCounts = await prisma.job.groupBy({
    by: ['status'],
    where: { clientId },
    _count: { status: true },
  });

  // Calculate average wait time (time between creation and first run)
  const avgWaitTime = await prisma.$queryRaw`
    SELECT AVG(EXTRACT(EPOCH FROM (j."updatedAt" - j."createdAt"))) as avg_wait_seconds
    FROM "Job" j
    WHERE j."clientId" = ${clientId} AND j.status IN ('succeeded', 'failed', 'dead')
  `;

  // Calculate success rate
  const totalCompleted = await prisma.job.count({
    where: {
      clientId,
      status: { in: ['succeeded', 'failed', 'dead'] },
    },
  });

  const totalSucceeded = await prisma.job.count({
    where: {
      clientId,
      status: 'succeeded',
    },
  });

  const successRate = totalCompleted > 0 ? (totalSucceeded / totalCompleted) * 100 : 0;

  // Format status counts
  const counts = {
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    dead: 0,
  };

  statusCounts.forEach((item) => {
    counts[item.status] = item._count.status;
  });

  return {
    clientId,
    counts,
    averageWaitTimeSeconds: avgWaitTime[0]?.avg_wait_seconds
      ? parseFloat(avgWaitTime[0].avg_wait_seconds)
      : 0,
    successRate: parseFloat(successRate.toFixed(2)),
    totalJobs: Object.values(counts).reduce((sum, count) => sum + count, 0),
  };
}

/**
 * Creates a job log entry
 * @param {string} jobId - Job ID
 * @param {string} level - Log level ('info' or 'error')
 * @param {string} message - Log message
 * @param {Object} meta - Additional metadata
 * @returns {Promise<Object>} Created log entry
 */
async function createJobLog(jobId, level, message, meta = {}) {
  return prisma.jobLog.create({
    data: {
      jobId,
      level,
      message,
      meta,
    },
  });
}

/**
 * Calculates exponential backoff delay for retry attempts
 * @param {number} attempts - Number of attempts made
 * @returns {number} Delay in milliseconds
 */
function calculateBackoff(attempts) {
  const delay = config.backoffBaseMs * Math.pow(2, attempts - 1);
  const maxDelay = 60 * 60 * 1000; // 1 hour max
  return Math.min(delay, maxDelay);
}

module.exports = {
  enqueueJob,
  acknowledgeJob,
  listJobs,
  getJob,
  retryJob,
  getClientMetrics,
  createJobLog,
  calculateBackoff,
};
