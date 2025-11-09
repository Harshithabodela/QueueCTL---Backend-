const { createTestClient, createTestJob, waitFor, sleep } = require('../helpers/testHelpers');
const dispatcher = require('../../src/worker/dispatcher');

describe('Dispatcher', () => {
  let client1, client2;

  beforeEach(async () => {
    client1 = await createTestClient('Client 1');
    client2 = await createTestClient('Client 2');
  });

  afterEach(async () => {
    if (dispatcher.isRunning) {
      await dispatcher.stop();
    }
  });

  describe('Single-Flight per Client', () => {
    test('should process only one job per client at a time', async () => {
      // Create multiple jobs for same client
      await createTestJob(client1.id, { priority: 10 });
      await createTestJob(client1.id, { priority: 5 });
      await createTestJob(client1.id, { priority: 1 });

      dispatcher.start();

      // Wait a bit for first job to be claimed
      await sleep(500);

      // Check that only one job is running
      const runningJobs = await global.prisma.job.findMany({
        where: { clientId: client1.id, status: 'running' },
      });

      expect(runningJobs.length).toBeLessThanOrEqual(1);
    });

    test('should process jobs for different clients in parallel', async () => {
      // Create jobs for different clients
      await createTestJob(client1.id);
      await createTestJob(client2.id);

      dispatcher.start();

      // Wait for jobs to be claimed
      await waitFor(async () => {
        const runningJobs = await global.prisma.job.count({
          where: { status: 'running' },
        });
        return runningJobs === 2;
      });

      // Both clients should have running jobs
      const client1Running = await global.prisma.job.count({
        where: { clientId: client1.id, status: 'running' },
      });
      const client2Running = await global.prisma.job.count({
        where: { clientId: client2.id, status: 'running' },
      });

      expect(client1Running).toBe(1);
      expect(client2Running).toBe(1);
    });
  });

  describe('Priority and FIFO Ordering', () => {
    test('should process jobs by priority (high to low)', async () => {
      const job1 = await createTestJob(client1.id, { priority: 1 });
      const job2 = await createTestJob(client1.id, { priority: 10 });
      const job3 = await createTestJob(client1.id, { priority: 5 });

      dispatcher.start();

      // Wait for first job to be claimed
      await waitFor(async () => {
        const job = await global.prisma.job.findUnique({ where: { id: job2.id } });
        return job?.status === 'running';
      });

      // High priority job should be claimed first
      const claimedJob = await global.prisma.job.findFirst({
        where: { clientId: client1.id, status: 'running' },
      });

      expect(claimedJob.id).toBe(job2.id);
    });

    test('should process jobs in FIFO order for same priority', async () => {
      const job1 = await createTestJob(client1.id, { priority: 5 });
      await sleep(100);
      const job2 = await createTestJob(client1.id, { priority: 5 });
      await sleep(100);
      const job3 = await createTestJob(client1.id, { priority: 5 });

      dispatcher.start();

      // Wait for first job to be claimed
      await waitFor(async () => {
        const count = await global.prisma.job.count({
          where: { clientId: client1.id, status: 'running' },
        });
        return count > 0;
      });

      // First job should be claimed
      const claimedJob = await global.prisma.job.findFirst({
        where: { clientId: client1.id, status: 'running' },
      });

      expect(claimedJob.id).toBe(job1.id);
    });
  });

  describe('Retry Logic and Backoff', () => {
    test('should retry failed jobs with backoff', async () => {
      // Mock processor to always fail
      jest.mock('../../src/worker/processor', () => ({
        processJob: jest.fn().mockRejectedValue(new Error('Test failure')),
      }));

      const job = await createTestJob(client1.id, { maxAttempts: 3 });

      dispatcher.start();

      // Wait for job to fail and be requeued
      await waitFor(async () => {
        const updatedJob = await global.prisma.job.findUnique({
          where: { id: job.id },
        });
        return updatedJob?.attempts === 1 && updatedJob?.status === 'queued';
      }, 10000);

      const updatedJob = await global.prisma.job.findUnique({
        where: { id: job.id },
      });

      expect(updatedJob.status).toBe('queued');
      expect(updatedJob.attempts).toBe(1);
      expect(updatedJob.runAt.getTime()).toBeGreaterThan(Date.now());
    });

    test('should move jobs to dead-letter queue after max attempts', async () => {
      // Mock processor to always fail
      jest.mock('../../src/worker/processor', () => ({
        processJob: jest.fn().mockRejectedValue(new Error('Test failure')),
      }));

      const job = await createTestJob(client1.id, { maxAttempts: 1 });

      dispatcher.start();

      // Wait for job to be moved to dead-letter queue
      await waitFor(async () => {
        const updatedJob = await global.prisma.job.findUnique({
          where: { id: job.id },
        });
        return updatedJob?.status === 'dead';
      }, 10000);

      const deadJob = await global.prisma.job.findUnique({
        where: { id: job.id },
      });

      expect(deadJob.status).toBe('dead');
      expect(deadJob.attempts).toBe(1);
    });
  });

  describe('Scheduled Jobs (runAt)', () => {
    test('should not process jobs before runAt time', async () => {
      const futureTime = new Date(Date.now() + 5000);
      await createTestJob(client1.id, { runAt: futureTime });

      dispatcher.start();

      await sleep(1000);

      // Job should still be queued
      const jobs = await global.prisma.job.findMany({
        where: { clientId: client1.id, status: 'running' },
      });

      expect(jobs).toHaveLength(0);
    });

    test('should process jobs after runAt time', async () => {
      const pastTime = new Date(Date.now() - 1000);
      await createTestJob(client1.id, { runAt: pastTime });

      dispatcher.start();

      // Wait for job to be claimed
      await waitFor(async () => {
        const count = await global.prisma.job.count({
          where: { clientId: client1.id, status: 'running' },
        });
        return count > 0;
      });

      const runningJobs = await global.prisma.job.findMany({
        where: { clientId: client1.id, status: 'running' },
      });

      expect(runningJobs).toHaveLength(1);
    });
  });

  describe('Graceful Shutdown', () => {
    test('should stop accepting new jobs on shutdown', async () => {
      await createTestJob(client1.id);

      dispatcher.start();
      await sleep(100);
      await dispatcher.stop();

      expect(dispatcher.isRunning).toBe(false);
    });
  });
});
