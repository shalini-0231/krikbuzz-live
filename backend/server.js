require('dotenv').config();

const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 404 handler for unmatched routes
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Basic Express error handler
app.use((err, req, res, next) => {
  console.error('HTTP error:', err);
  if (res.headersSent) {
    return next(err);
  }
  const status = err.status || err.statusCode || 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

const server = http.createServer(app);

// Standard WebSocket server at /ws (replay/live event streaming not yet implemented)
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  let matchId = null;
  let since = null;

  try {
    const requestUrl = new URL(
      req.url || '/ws',
      `http://${req.headers.host || 'localhost'}`
    );
    matchId = requestUrl.searchParams.get('matchId');
    since = requestUrl.searchParams.get('since');
  } catch (err) {
    console.error('Failed to parse WebSocket URL query parameters:', err);
    ws.close(1008, 'Invalid request URL');
    return;
  }

  ws.matchId = matchId;
  ws.since = since;

  console.log('WebSocket client connected', { matchId, since });

  ws.on('error', (err) => {
    console.error('WebSocket client error:', err);
  });

  ws.on('close', () => {
    console.log('WebSocket client disconnected', { matchId });
  });
});

wss.on('error', (err) => {
  console.error('WebSocket server error:', err);
});

server.on('error', (err) => {
  console.error('HTTP server error:', err);
});

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws`);
});

