const http = require('http');
const config = require('./src/config/env');
const { connectDB, disconnectDB } = require('./src/config/db');
const { createApp } = require('./src/app');
const { wsHub } = require('./src/services/wsHub');
const { seedAll } = require('./src/services/seed');
const { matchEngine } = require('./src/services/matchEngine');
const { getConfiguredProvider } = require('./src/services/aiService');

async function start() {
  await connectDB(config.mongoUri);
  console.log(`MongoDB connected: ${config.mongoUri}`);

  await seedAll();
  console.log(`Seeded demo match ('demo') and admin (${config.adminEmail})`);

  await wsHub.initRedisIfConfigured();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  server.on('error', (err) => {
    console.error('HTTP server error:', err);
  });

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live backend listening on http://localhost:${config.port}`);
    console.log(`Health check: http://localhost:${config.port}/api/health`);
    console.log(`WebSocket endpoint: ws://localhost:${config.port}/ws?matchId=demo&since=0`);
    console.log(`AI provider: ${getConfiguredProvider() || 'grounded-engine (no API key set)'}`);
    matchEngine.startSimulator('demo');
  });

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}, shutting down gracefully...`);
    matchEngine.stopAll();
    await wsHub.close();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('Failed to start Krikbuzz Live server:', err);
  process.exit(1);
});
