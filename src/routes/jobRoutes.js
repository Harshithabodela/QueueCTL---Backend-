const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/auth');
const jobController = require('../controllers/jobController');
const {
  validateRequest,
  validateQuery,
  validateParams,
  enqueueJobSchema,
  ackJobSchema,
  retryJobSchema,
  listJobsSchema,
  jobIdSchema,
} = require('../utils/validation');

const router = express.Router();

/**
 * Rate limiter for job enqueue endpoint
 * Prevents abuse by limiting requests per client
 */
const enqueueRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
  message: 'Too many job enqueue requests, please try again later',
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Job routes
 * All routes require authentication via API key
 */

// POST /v1/jobs - Enqueue a new job
router.post(
  '/',
  enqueueRateLimiter,
  authenticate,
  validateRequest(enqueueJobSchema),
  jobController.enqueueJob
);

// GET /v1/jobs - List jobs
router.get('/', authenticate, validateQuery(listJobsSchema), jobController.listJobs);

// GET /v1/jobs/:id - Get single job
router.get('/:id', authenticate, validateParams(jobIdSchema), jobController.getJob);

// POST /v1/jobs/:id/ack - Acknowledge job
router.post(
  '/:id/ack',
  authenticate,
  validateParams(jobIdSchema),
  validateRequest(ackJobSchema),
  jobController.acknowledgeJob
);

// POST /v1/jobs/:id/retry - Retry failed/dead job
router.post(
  '/:id/retry',
  authenticate,
  validateParams(jobIdSchema),
  validateRequest(retryJobSchema),
  jobController.retryJob
);

// GET /v1/metrics - Get client metrics
router.get('/metrics', authenticate, jobController.getMetrics);

module.exports = router;
