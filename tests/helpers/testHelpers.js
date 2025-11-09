const { randomUUID } = require('crypto');

/**
 * Test helper functions
 */

/**
 * Creates a test client with unique API key
 * @param {string} name - Client name
 * @returns {Promise<Object>} Created client
 */
async function createTestClient(name = 'Test Client') {
  return global.prisma.client.create({
    data: {
      name,
      apiKey: `test_${randomUUID()}`,
    },
  });
}

/**
 * Creates a test job
 * @param {string} clientId - Client ID
 * @param {Object} overrides - Job data overrides
 * @returns {Promise<Object>} Created job
 */
async function createTestJob(clientId, overrides = {}) {
  return global.prisma.job.create({
    data: {
      clientId,
      payload: { type: 'test' },
      status: 'queued',
      ...overrides,
    },
  });
}

/**
 * Waits for a condition to be true
 * @param {Function} condition - Async function that returns boolean
 * @param {number} timeout - Timeout in milliseconds
 * @param {number} interval - Check interval in milliseconds
 * @returns {Promise<void>}
 */
async function waitFor(condition, timeout = 5000, interval = 100) {
  const startTime = Date.now();
  while (Date.now() - startTime < timeout) {
    if (await condition()) {
      return;
    }
    await sleep(interval);
  }
  throw new Error('Timeout waiting for condition');
}

/**
 * Sleep for specified duration
 * @param {number} ms - Milliseconds
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  createTestClient,
  createTestJob,
  waitFor,
  sleep,
};
