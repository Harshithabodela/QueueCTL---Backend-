const asyncHandler = require('../utils/asyncHandler');
const jobService = require('../services/jobService');

/**
 * Job controller
 * Handles HTTP requests for job-related operations
 */

/**
 * POST /v1/jobs - Enqueue a new job
 */
const enqueueJob = asyncHandler(async (req, res) => {
  const job = await jobService.enqueueJob(req.clientId, req.validatedData);

  res.status(201).json({
    success: true,
    data: job,
  });
});

/**
 * POST /v1/jobs/:id/ack - Acknowledge job completion
 */
const acknowledgeJob = asyncHandler(async (req, res) => {
  const { id } = req.validatedParams;
  const { status, error } = req.validatedData;

  const job = await jobService.acknowledgeJob(id, req.clientId, status, error);

  res.json({
    success: true,
    data: job,
  });
});

/**
 * GET /v1/jobs - List jobs with filters
 */
const listJobs = asyncHandler(async (req, res) => {
  const result = await jobService.listJobs(req.clientId, req.validatedQuery);

  res.json({
    success: true,
    data: result.jobs,
    pagination: result.pagination,
  });
});

/**
 * GET /v1/jobs/:id - Get a single job
 */
const getJob = asyncHandler(async (req, res) => {
  const { id } = req.validatedParams;
  const job = await jobService.getJob(id, req.clientId);

  res.json({
    success: true,
    data: job,
  });
});

/**
 * POST /v1/jobs/:id/retry - Retry a failed/dead job
 */
const retryJob = asyncHandler(async (req, res) => {
  const { id } = req.validatedParams;
  const { runAt } = req.validatedData;

  const job = await jobService.retryJob(id, req.clientId, runAt);

  res.json({
    success: true,
    data: job,
  });
});

/**
 * GET /v1/metrics - Get client metrics
 */
const getMetrics = asyncHandler(async (req, res) => {
  const metrics = await jobService.getClientMetrics(req.clientId);

  res.json({
    success: true,
    data: metrics,
  });
});

module.exports = {
  enqueueJob,
  acknowledgeJob,
  listJobs,
  getJob,
  retryJob,
  getMetrics,
};
