/**
 * OpenAPI/Swagger Documentation
 * Provides interactive API documentation at /docs
 */

const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'QueueCTL API',
    version: '1.0.0',
    description:
      'Per-client sequential job queue system with FIFO ordering, retry logic, and dead-letter queue support',
    contact: {
      name: 'API Support',
    },
  },
  servers: [
    {
      url: 'http://localhost:3000/v1',
      description: 'Development server',
    },
  ],
  components: {
    securitySchemes: {
      ApiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'x-api-key',
        description: 'API key for client authentication',
      },
    },
    schemas: {
      Job: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'clx123abc' },
          clientId: { type: 'string', example: 'clx456def' },
          payload: { type: 'object', example: { type: 'email', to: 'user@example.com' } },
          status: { type: 'string', enum: ['queued', 'running', 'succeeded', 'failed', 'dead'] },
          priority: { type: 'integer', example: 5 },
          runAt: { type: 'string', format: 'date-time' },
          attempts: { type: 'integer', example: 0 },
          maxAttempts: { type: 'integer', example: 3 },
          lastError: { type: 'string', nullable: true },
          idempotencyKey: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      EnqueueRequest: {
        type: 'object',
        properties: {
          payload: { type: 'object', example: { type: 'email', to: 'user@example.com' } },
          priority: { type: 'integer', minimum: 0, maximum: 100, default: 0 },
          runAt: { type: 'string', format: 'date-time', description: 'Schedule for future' },
          maxAttempts: { type: 'integer', minimum: 1, maximum: 10, default: 3 },
          idempotencyKey: { type: 'string', description: 'Unique key for idempotent requests' },
        },
      },
      AckRequest: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { type: 'string', enum: ['succeeded', 'failed'] },
          error: { type: 'string', description: 'Error message if status is failed' },
        },
      },
      RetryRequest: {
        type: 'object',
        properties: {
          runAt: { type: 'string', format: 'date-time', description: 'Schedule retry time' },
        },
      },
      Metrics: {
        type: 'object',
        properties: {
          clientId: { type: 'string' },
          counts: {
            type: 'object',
            properties: {
              queued: { type: 'integer' },
              running: { type: 'integer' },
              succeeded: { type: 'integer' },
              failed: { type: 'integer' },
              dead: { type: 'integer' },
            },
          },
          averageWaitTimeSeconds: { type: 'number' },
          successRate: { type: 'number' },
          totalJobs: { type: 'integer' },
        },
      },
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              message: { type: 'string' },
              statusCode: { type: 'integer' },
              details: { type: 'object', nullable: true },
              requestId: { type: 'string' },
            },
          },
        },
      },
    },
  },
  security: [{ ApiKeyAuth: [] }],
  paths: {
    '/jobs': {
      post: {
        summary: 'Enqueue a new job',
        tags: ['Jobs'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/EnqueueRequest' },
            },
          },
        },
        responses: {
          201: {
            description: 'Job enqueued successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Job' },
                  },
                },
              },
            },
          },
          400: {
            description: 'Validation error',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
          401: {
            description: 'Unauthorized',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
      get: {
        summary: 'List jobs',
        tags: ['Jobs'],
        parameters: [
          {
            name: 'status',
            in: 'query',
            schema: { type: 'string', enum: ['queued', 'running', 'succeeded', 'failed', 'dead'] },
          },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Jobs retrieved successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { type: 'array', items: { $ref: '#/components/schemas/Job' } },
                    pagination: {
                      type: 'object',
                      properties: {
                        nextCursor: { type: 'string', nullable: true },
                        hasMore: { type: 'boolean' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/jobs/{id}': {
      get: {
        summary: 'Get a single job',
        tags: ['Jobs'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: 'Job retrieved successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Job' },
                  },
                },
              },
            },
          },
          404: {
            description: 'Job not found',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
          },
        },
      },
    },
    '/jobs/{id}/ack': {
      post: {
        summary: 'Acknowledge job completion',
        tags: ['Jobs'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AckRequest' } } },
        },
        responses: {
          200: {
            description: 'Job acknowledged',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Job' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/jobs/{id}/retry': {
      post: {
        summary: 'Retry a failed or dead job',
        tags: ['Jobs'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RetryRequest' } },
          },
        },
        responses: {
          200: {
            description: 'Job retry scheduled',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Job' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/metrics': {
      get: {
        summary: 'Get client metrics',
        tags: ['Metrics'],
        responses: {
          200: {
            description: 'Metrics retrieved successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Metrics' },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

module.exports = swaggerDocument;
