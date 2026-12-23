const express = require('express');
const cors = require('cors');
const config = require('./config/env');
const authRoutes = require('./routes/auth');
const matchRoutes = require('./routes/matches');

function createApp() {
  const app = express();

  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Required health contract: exact shape { "status": "ok" }
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);

  // 404 handler for unmatched routes
  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Centralized Express error handler
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error('HTTP error:', err);
    }
    return res.status(status).json({
      error: status >= 500 && config.nodeEnv === 'production'
        ? 'Internal server error'
        : err.message || 'Internal server error',
    });
  });

  return app;
}

module.exports = { createApp };

