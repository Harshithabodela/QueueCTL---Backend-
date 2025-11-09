const { prisma } = require('../db/prisma');
const { UnauthorizedError } = require('../utils/errors');
const asyncHandler = require('../utils/asyncHandler');

/**
 * API Key authentication middleware
 * Validates the x-api-key header against stored client API keys
 * Attaches the authenticated client to req.client
 */
const authenticate = asyncHandler(async (req, res, next) => {
  const apiKey = req.headers['x-api-key'];

  if (!apiKey) {
    throw new UnauthorizedError('API key is required. Please provide x-api-key header.');
  }

  // Look up client by API key
  const client = await prisma.client.findUnique({
    where: { apiKey },
  });

  if (!client) {
    throw new UnauthorizedError('Invalid API key');
  }

  // Attach client to request for use in route handlers
  req.client = client;
  req.clientId = client.id;

  next();
});

module.exports = {
  authenticate,
};
