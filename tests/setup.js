const { PrismaClient } = require('@prisma/client');

// Test database setup - use DATABASE_URL from environment or fallback to local
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    'postgresql://queuectl:queuectl123@localhost:5432/queuectl_test?schema=public';
}

const prisma = new PrismaClient();

/**
 * Clean database before each test
 */
beforeEach(async () => {
  await prisma.jobLog.deleteMany({});
  await prisma.job.deleteMany({});
  await prisma.client.deleteMany({});
});

/**
 * Cleanup after all tests
 */
afterAll(async () => {
  await prisma.$disconnect();
});

global.prisma = prisma;
