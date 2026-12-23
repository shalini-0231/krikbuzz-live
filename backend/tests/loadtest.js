/**
 * Realtime fan-out benchmark (M3 Evaluation Checklist):
 * Opens 50 concurrent WebSocket clients on /ws?matchId=demo and verifies
 * every client receives every simulated ball within 1000 ms.
 *
 * Usage:
 *   npm run test:load (spins up an isolated in-process server & DB)
 */
const http = require('http');
const WebSocket = require('ws');
const mongoose = require('mongoose');

process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live_load_test';
process.env.ENABLE_SIMULATOR = 'false';

const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const { wsHub } = require('../src/services/wsHub');
const { seedAll } = require('../src/services/seed');
const { matchEngine } = require('../src/services/matchEngine');

const CLIENT_COUNT = 50;
const BALLS_TO_SEND = 5;

async function run() {
  await connectDB(process.env.MONGO_URI);
  await mongoose.connection.dropDatabase();
  await seedAll();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws?matchId=demo`;

  console.log(`Connecting ${CLIENT_COUNT} concurrent WebSocket clients to ${wsUrl}...`);
  const clients = [];
  const receipts = new Map(); // seq -> number[] latencies

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        ws.clientId = idx;
        ws.receivedCount = 0;
        ws.once('open', () => {
          clients.push(ws);
          resolve();
        });
        ws.once('error', reject);
      });
    })
  );

  console.log(`All ${clients.length} clients connected. Delivering ${BALLS_TO_SEND} balls...`);

  const allLatencies = [];

  for (let i = 1; i <= BALLS_TO_SEND; i += 1) {
    const startTimes = new Map();
    let resolveBall;
    const ballPromise = new Promise((resolve) => {
      resolveBall = resolve;
    });

    const receivedSet = new Set();
    const onMessage = (clientIdx) => (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball' && startTimes.has(msg.seq) && !receivedSet.has(clientIdx)) {
        const latency = Date.now() - startTimes.get(msg.seq);
        receivedSet.add(clientIdx);
        allLatencies.push(latency);
        if (!receipts.has(msg.seq)) receipts.set(msg.seq, []);
        receipts.get(msg.seq).push(latency);
        if (receivedSet.size === CLIENT_COUNT) {
          resolveBall();
        }
      }
    };

    const handlers = clients.map((ws, idx) => {
      const fn = onMessage(idx);
      ws.on('message', fn);
      return { ws, fn };
    });

    const sendAt = Date.now();
    // Predict next seq = i
    startTimes.set(i, sendAt);
    await matchEngine.deliverNextBall('demo');

    await Promise.race([
      ballPromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Ball ${i} timed out: only ${receivedSet.size}/${CLIENT_COUNT} received`)), 3000)
      ),
    ]);

    for (const { ws, fn } of handlers) {
      ws.off('message', fn);
    }

    const lats = receipts.get(i) || [];
    const maxLat = Math.max(...lats);
    console.log(`  Ball seq=${i}: ${receivedSet.size}/${CLIENT_COUNT} clients received (max ${maxLat}ms)`);
  }

  allLatencies.sort((a, b) => a - b);
  const min = allLatencies[0];
  const p50 = allLatencies[Math.floor(allLatencies.length * 0.5)];
  const p95 = allLatencies[Math.floor(allLatencies.length * 0.95)];
  const max = allLatencies[allLatencies.length - 1];

  console.log(`\nSummary (${allLatencies.length} total deliveries across ${CLIENT_COUNT} clients):`);
  console.log(`  min=${min}ms  p50=${p50}ms  p95=${p95}ms  max=${max}ms`);

  for (const ws of clients) ws.close();
  await wsHub.close();
  await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await disconnectDB();

  if (max >= 1000) {
    console.error(`FAIL: max latency ${max}ms exceeded 1000ms SLA`);
    process.exit(1);
  }
  console.log('PASS: Every ball delivered to all 50 clients in well under 1 second!');
}

run().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});

