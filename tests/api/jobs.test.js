const request = require('supertest');
const app = require('../../src/app');
const { createTestClient } = require('../helpers/testHelpers');

describe('Job API Endpoints', () => {
  let client;
  let apiKey;

  beforeEach(async () => {
    client = await createTestClient('API Test Client');
    apiKey = client.apiKey;
  });

  describe('POST /v1/jobs - Enqueue Job', () => {
    test('should enqueue a job successfully', async () => {
      const payload = { type: 'email', to: 'test@example.com' };

      const response = await request(app)
        .post('/v1/jobs')
        .set('x-api-key', apiKey)
        .send({ payload })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toMatchObject({
        clientId: client.id,
        payload,
        status: 'queued',
        priority: 0,
        attempts: 0,
      });
    });

    test('should respect priority and runAt', async () => {
      const runAt = new Date(Date.now() + 60000).toISOString();

      const response = await request(app)
        .post('/v1/jobs')
        .set('x-api-key', apiKey)
        .send({
          payload: { type: 'test' },
          priority: 10,
          runAt,
          maxAttempts: 5,
        })
        .expect(201);

      expect(response.body.data.priority).toBe(10);
      expect(response.body.data.maxAttempts).toBe(5);
    });

    test('should enforce idempotency', async () => {
      const idempotencyKey = 'test-key-123';
      const payload = { type: 'test' };

      // First request
      const response1 = await request(app)
        .post('/v1/jobs')
        .set('x-api-key', apiKey)
        .send({ payload, idempotencyKey })
        .expect(201);

      // Second request with same key
      const response2 = await request(app)
        .post('/v1/jobs')
        .set('x-api-key', apiKey)
        .send({ payload, idempotencyKey })
        .expect(201);

      // Should return the same job
      expect(response1.body.data.id).toBe(response2.body.data.id);

      // Verify only one job was created
      const jobs = await global.prisma.job.findMany({
        where: { clientId: client.id },
      });
      expect(jobs).toHaveLength(1);
    });

    test('should require authentication', async () => {
      await request(app).post('/v1/jobs').send({ payload: {} }).expect(401);
    });

    test('should reject invalid API key', async () => {
      await request(app)
        .post('/v1/jobs')
        .set('x-api-key', 'invalid-key')
        .send({ payload: {} })
        .expect(401);
    });

    test('should validate request body', async () => {
      const response = await request(app)
        .post('/v1/jobs')
        .set('x-api-key', apiKey)
        .send({ priority: 'invalid' })
        .expect(400);

      expect(response.body.error.message).toContain('Validation failed');
    });
  });

  describe('GET /v1/jobs - List Jobs', () => {
    test('should list jobs for authenticated client', async () => {
      // Create jobs
      await global.prisma.job.createMany({
        data: [
          { clientId: client.id, payload: {}, status: 'queued' },
          { clientId: client.id, payload: {}, status: 'succeeded' },
        ],
      });

      const response = await request(app)
        .get('/v1/jobs')
        .set('x-api-key', apiKey)
        .expect(200);

      expect(response.body.data).toHaveLength(2);
    });

    test('should filter by status', async () => {
      await global.prisma.job.createMany({
        data: [
          { clientId: client.id, payload: {}, status: 'queued' },
          { clientId: client.id, payload: {}, status: 'succeeded' },
        ],
      });

      const response = await request(app)
        .get('/v1/jobs?status=queued')
        .set('x-api-key', apiKey)
        .expect(200);

      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].status).toBe('queued');
    });

    test('should support pagination', async () => {
      // Create multiple jobs
      await global.prisma.job.createMany({
        data: Array.from({ length: 25 }, () => ({
          clientId: client.id,
          payload: {},
          status: 'queued',
        })),
      });

      const response = await request(app)
        .get('/v1/jobs?limit=10')
        .set('x-api-key', apiKey)
        .expect(200);

      expect(response.body.data).toHaveLength(10);
      expect(response.body.pagination.hasMore).toBe(true);
      expect(response.body.pagination.nextCursor).toBeTruthy();
    });
  });

  describe('GET /v1/jobs/:id - Get Job', () => {
    test('should get a single job', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: { type: 'test' },
          status: 'queued',
        },
      });

      const response = await request(app)
        .get(`/v1/jobs/${job.id}`)
        .set('x-api-key', apiKey)
        .expect(200);

      expect(response.body.data.id).toBe(job.id);
      expect(response.body.data.logs).toBeDefined();
    });

    test('should return 404 for non-existent job', async () => {
      await request(app)
        .get('/v1/jobs/non-existent-id')
        .set('x-api-key', apiKey)
        .expect(404);
    });

    test('should not return jobs from other clients', async () => {
      const otherClient = await createTestClient('Other Client');
      const job = await global.prisma.job.create({
        data: {
          clientId: otherClient.id,
          payload: {},
          status: 'queued',
        },
      });

      await request(app).get(`/v1/jobs/${job.id}`).set('x-api-key', apiKey).expect(404);
    });
  });

  describe('POST /v1/jobs/:id/ack - Acknowledge Job', () => {
    test('should acknowledge job as succeeded', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: {},
          status: 'running',
        },
      });

      const response = await request(app)
        .post(`/v1/jobs/${job.id}/ack`)
        .set('x-api-key', apiKey)
        .send({ status: 'succeeded' })
        .expect(200);

      expect(response.body.data.status).toBe('succeeded');
    });

    test('should acknowledge job as failed with error', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: {},
          status: 'running',
        },
      });

      const response = await request(app)
        .post(`/v1/jobs/${job.id}/ack`)
        .set('x-api-key', apiKey)
        .send({ status: 'failed', error: 'Test error' })
        .expect(200);

      expect(response.body.data.status).toBe('failed');
      expect(response.body.data.lastError).toBe('Test error');
    });

    test('should reject acknowledgment for non-running job', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: {},
          status: 'queued',
        },
      });

      await request(app)
        .post(`/v1/jobs/${job.id}/ack`)
        .set('x-api-key', apiKey)
        .send({ status: 'succeeded' })
        .expect(400);
    });
  });

  describe('POST /v1/jobs/:id/retry - Retry Job', () => {
    test('should retry a failed job', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: {},
          status: 'failed',
          attempts: 2,
        },
      });

      const response = await request(app)
        .post(`/v1/jobs/${job.id}/retry`)
        .set('x-api-key', apiKey)
        .send({})
        .expect(200);

      expect(response.body.data.status).toBe('queued');
      expect(response.body.data.attempts).toBe(0);
    });

    test('should retry a dead job', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: {},
          status: 'dead',
          attempts: 3,
        },
      });

      const response = await request(app)
        .post(`/v1/jobs/${job.id}/retry`)
        .set('x-api-key', apiKey)
        .send({})
        .expect(200);

      expect(response.body.data.status).toBe('queued');
    });

    test('should reject retry for non-failed/dead job', async () => {
      const job = await global.prisma.job.create({
        data: {
          clientId: client.id,
          payload: {},
          status: 'succeeded',
        },
      });

      await request(app)
        .post(`/v1/jobs/${job.id}/retry`)
        .set('x-api-key', apiKey)
        .send({})
        .expect(400);
    });
  });

  describe('GET /v1/metrics - Client Metrics', () => {
    test('should return client metrics', async () => {
      // Create jobs with different statuses
      await global.prisma.job.createMany({
        data: [
          { clientId: client.id, payload: {}, status: 'queued' },
          { clientId: client.id, payload: {}, status: 'queued' },
          { clientId: client.id, payload: {}, status: 'running' },
          { clientId: client.id, payload: {}, status: 'succeeded' },
          { clientId: client.id, payload: {}, status: 'failed' },
        ],
      });

      const response = await request(app).get('/v1/metrics').set('x-api-key', apiKey).expect(200);

      expect(response.body.data).toMatchObject({
        clientId: client.id,
        counts: {
          queued: 2,
          running: 1,
          succeeded: 1,
          failed: 1,
          dead: 0,
        },
        totalJobs: 5,
      });
      expect(response.body.data.successRate).toBeDefined();
      expect(response.body.data.averageWaitTimeSeconds).toBeDefined();
    });
  });
});
