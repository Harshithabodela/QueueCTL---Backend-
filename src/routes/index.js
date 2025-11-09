const express = require('express');
const jobRoutes = require('./jobRoutes');
const { authenticate } = require('../middleware/auth');
const jobController = require('../controllers/jobController');

const router = express.Router();

/**
 * API route definitions
 * Version 1 API endpoints
 */

// Health check endpoint (no auth required)
router.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'QueueCTL API is running',
    timestamp: new Date().toISOString(),
  });
});

// Job routes
router.use('/jobs', jobRoutes);

// Metrics endpoint (separate from job routes for clarity)
router.get('/metrics', authenticate, jobController.getMetrics);

module.exports = router;
