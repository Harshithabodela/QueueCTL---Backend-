const { z } = require('zod');

/**
 * Zod validation schemas for API request validation
 * Provides type-safe validation with detailed error messages
 */

/**
 * Schema for enqueuing a new job
 */
const enqueueJobSchema = z.object({
  payload: z.record(z.any()).default({}),
  priority: z.number().int().min(0).max(100).optional().default(0),
  runAt: z.string().datetime().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional().default(3),
  idempotencyKey: z.string().min(1).max(255).optional(),
});

/**
 * Schema for acknowledging a job (success or failure)
 */
const ackJobSchema = z.object({
  status: z.enum(['succeeded', 'failed']),
  error: z.string().max(5000).optional(),
});

/**
 * Schema for retrying a job
 */
const retryJobSchema = z.object({
  runAt: z.string().datetime().optional(),
});

/**
 * Schema for listing jobs with filters
 */
const listJobsSchema = z.object({
  status: z.enum(['queued', 'running', 'succeeded', 'failed', 'dead']).optional(),
  limit: z.string().transform(Number).pipe(z.number().int().min(1).max(100)).optional().default('20'),
  cursor: z.string().optional(),
});

/**
 * Schema for job ID parameter validation
 */
const jobIdSchema = z.object({
  id: z.string().min(1),
});

/**
 * Validates request data against a Zod schema
 * @param {Object} schema - Zod schema to validate against
 * @returns {Function} Express middleware function
 */
function validateRequest(schema) {
  return (req, res, next) => {
    try {
      const validated = schema.parse(req.body);
      req.validatedData = validated;
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          error: {
            message: 'Validation failed',
            details: error.errors,
          },
        });
      }
      next(error);
    }
  };
}

/**
 * Validates query parameters against a Zod schema
 * @param {Object} schema - Zod schema to validate against
 * @returns {Function} Express middleware function
 */
function validateQuery(schema) {
  return (req, res, next) => {
    try {
      const validated = schema.parse(req.query);
      req.validatedQuery = validated;
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          error: {
            message: 'Query validation failed',
            details: error.errors,
          },
        });
      }
      next(error);
    }
  };
}

/**
 * Validates URL parameters against a Zod schema
 * @param {Object} schema - Zod schema to validate against
 * @returns {Function} Express middleware function
 */
function validateParams(schema) {
  return (req, res, next) => {
    try {
      const validated = schema.parse(req.params);
      req.validatedParams = validated;
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          error: {
            message: 'Parameter validation failed',
            details: error.errors,
          },
        });
      }
      next(error);
    }
  };
}

module.exports = {
  enqueueJobSchema,
  ackJobSchema,
  retryJobSchema,
  listJobsSchema,
  jobIdSchema,
  validateRequest,
  validateQuery,
  validateParams,
};
