const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const { logger } = require('./utils/logger');
const requestId = require('./middleware/requestId');
const errorHandler = require('./middleware/errorHandler');
const routes = require('./routes');
const swaggerDoc = require('./docs/swagger');

const app = express();

// Basic security
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  credentials: true
}));

// Parse JSON and URL-encoded bodies
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Add request ID for tracking
app.use(requestId);

// Log all requests
app.use((req, res, next) => {
  logger.info(
    {
      requestId: req.requestId,
      method: req.method,
      url: req.url,
      ip: req.ip,
    },
    'Incoming request'
  );
  next();
});

/**
 * Swagger API documentation
 * Available at /docs
 */
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

/**
 * API routes
 * All routes are prefixed with /v1
 */
app.use('/v1', routes);

/**
 * Root endpoint
 */
app.get('/', (req, res) => {
  res.json({
    message: 'QueueCTL API',
    version: '1.0.0',
    documentation: '/docs',
    health: '/v1/health',
  });
});

/**
 * 404 handler for undefined routes
 */
app.use((req, res) => {
  res.status(404).json({
    error: {
      message: 'Route not found',
      statusCode: 404,
      path: req.url,
    },
  });
});

/**
 * Global error handler
 * Must be last middleware
 */
app.use(errorHandler);

module.exports = app;
