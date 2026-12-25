const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const WebSocket = require('ws');
const mongoose = require('mongoose');

// Ensure isolated test database & disable auto simulator during contract tests
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/krikbuzz_live_contract_test';
process.env.ENABLE_SIMULATOR = 'false';
process.env.OVERS_PER_INNINGS = '3';
process.env.CHAT_RATE_LIMIT_MAX = '5';
process.env.CHAT_RATE_LIMIT_WINDOW_MS = '10000';
process.env.ADMIN_EMAIL = 'admin@krikbuzz.test';
process.env.ADMIN_PASSWORD = 'AdminPassword123!';

// Clear LLM keys in deterministic contract test run
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.OPENAI_API_KEY;

const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const { wsHub } = require('../src/services/wsHub');
const { seedAll } = require('../src/services/seed');
const { matchEngine } = require('../src/services/matchEngine');

let server;
let baseUrl;
let wsBaseUrl;
let adminToken;
let fan1Token;
let fan2Token;

async function jsonReq(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  await connectDB(process.env.MONGO_URI);
  await mongoose.connection.dropDatabase();
  await seedAll();

  const app = createApp();
  server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  matchEngine.stopAll();
  await wsHub.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('1. Health endpoint returns exact { status: "ok" }', async () => {
  const { status, data } = await jsonReq('/api/health');
  assert.equal(status, 200);
  assert.deepEqual(data, { status: 'ok' });
});

test('2. Auth signup/login enforces fan role on signup and protects admin endpoint', async () => {
  // Attempt privilege escalation on signup
  const s1 = await jsonReq('/api/auth/signup', {
    method: 'POST',
    body: { email: 'fan1@test.com', password: 'Password1!', name: 'Aarav', role: 'admin' },
  });
  assert.equal(s1.status, 201);
  assert.ok(s1.data.token);
  assert.equal(s1.data.user.role, 'fan'); // MUST be fan, never admin
  fan1Token = s1.data.token;

  // Duplicate email rejected
  const dup = await jsonReq('/api/auth/signup', {
    method: 'POST',
    body: { email: 'fan1@test.com', password: 'Password1!', name: 'Dup' },
  });
  assert.equal(dup.status, 409);

  // Second fan
  const s2 = await jsonReq('/api/auth/signup', {
    method: 'POST',
    body: { email: 'fan2@test.com', password: 'Password1!', name: 'Diya' },
  });
  assert.equal(s2.status, 201);
  fan2Token = s2.data.token;

  // Admin login
  const adminLogin = await jsonReq('/api/auth/login', {
    method: 'POST',
    body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  adminToken = adminLogin.data.token;

  // Simulate without auth -> 401
  const noAuth = await jsonReq('/api/matches/demo/simulate', { method: 'POST', body: {} });
  assert.equal(noAuth.status, 401);

  // Simulate as fan -> 403
  const fanSim = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    body: {},
    token: fan1Token,
  });
  assert.equal(fanSim.status, 403);
});

test('3. Predictions accept pre-over, reject duplicates, lock on start, score on over end, and update leaderboard', async () => {
  // Invalid bucket -> 400
  const badBucket = await jsonReq('/api/matches/demo/predictions', {
    method: 'POST',
    body: { innings: 1, over: 1, bucket: '100+' },
    token: fan1Token,
  });
  assert.equal(badBucket.status, 400);

  // fan1 predicts 6-10 for innings 1 over 1
  const p1 = await jsonReq('/api/matches/demo/predictions', {
    method: 'POST',
    body: { innings: 1, over: 1, bucket: '6-10' },
    token: fan1Token,
  });
  assert.equal(p1.status, 201);

  // fan1 duplicate prediction for same over -> 409
  const p1Dup = await jsonReq('/api/matches/demo/predictions', {
    method: 'POST',
    body: { innings: 1, over: 1, bucket: '0-5' },
    token: fan1Token,
  });
  assert.equal(p1Dup.status, 409);

  // fan2 predicts 0-5 for innings 1 over 1
  const p2 = await jsonReq('/api/matches/demo/predictions', {
    method: 'POST',
    body: { innings: 1, over: 1, bucket: '0-5' },
    token: fan2Token,
  });
  assert.equal(p2.status, 201);

  // Admin bowls 1 ball (4 runs) to start over 1
  const sim1 = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    body: { outcome: '4' },
    token: adminToken,
  });
  assert.equal(sim1.status, 201);
  assert.equal(sim1.data.ball.seq, 1);

  // Now over 1 is LOCKED -> 409
  const locked = await jsonReq('/api/matches/demo/predictions', {
    method: 'POST',
    body: { innings: 1, over: 1, bucket: '6-10' },
    token: fan2Token,
  });
  assert.equal(locked.status, 409);

  // Finish over 1 with 5 more balls: 1, 1, 2, 0, 1 -> total over runs = 4+1+1+2+0+1 = 9 (bucket 6-10)
  for (const outcome of ['1', '1', '2', '0', '1']) {
    const r = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
      body: { outcome },
      token: adminToken,
    });
    assert.equal(r.status, 201);
  }

  // Leaderboard: fan1 exact (6-10) = 10, fan2 adjacent (0-5) = 3
  const lb = await jsonReq('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.data.leaderboard.length, 2);
  assert.equal(lb.data.leaderboard[0].name, 'Aarav');
  assert.equal(lb.data.leaderboard[0].points, 10);
  assert.equal(lb.data.leaderboard[1].name, 'Diya');
  assert.equal(lb.data.leaderboard[1].points, 3);
});

test('4. Sequenced balls API and WebSocket replay + live fan-out with zero gaps/dupes', async () => {
  // REST replay since seq=2 should return seq 3, 4, 5, 6
  const rest = await jsonReq('/api/matches/demo/balls?since=2');
  assert.equal(rest.status, 200);
  assert.deepEqual(
    rest.data.balls.map((b) => b.seq),
    [3, 4, 5, 6]
  );

  // WebSocket client reconnects with since=2 and receives 3,4,5,6 in order BEFORE live 7,8
  const receivedBalls = [];
  const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=2`);

  const gotAll = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out, got ${receivedBalls.map((b) => b.seq)}`)), 5000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        receivedBalls.push(msg);
        if (receivedBalls.length === 6) {
          clearTimeout(timer);
          resolve();
        }
      }
    });
    ws.on('error', reject);
  });

  await new Promise((resolve) => ws.once('open', resolve));
  // Fire 2 live balls immediately while/after replay starts
  await jsonReq('/api/matches/demo/simulate', { method: 'POST', body: { outcome: '6' }, token: adminToken });
  await jsonReq('/api/matches/demo/simulate', { method: 'POST', body: { outcome: 'W' }, token: adminToken });

  await gotAll;
  ws.close();

  assert.deepEqual(
    receivedBalls.map((b) => b.seq),
    [3, 4, 5, 6, 7, 8]
  );
});

test('5. Fan chat enforces AI moderation (422) and rate limit (5 msgs / 10s -> 429)', async () => {
  // Abusive message -> 422
  const blocked = await jsonReq('/api/matches/demo/chat', {
    method: 'POST',
    body: { text: 'you are a stupid idiot' },
    token: fan1Token,
  });
  assert.equal(blocked.status, 422);

  // 5 clean messages succeed
  for (let i = 1; i <= 5; i += 1) {
    const ok = await jsonReq('/api/matches/demo/chat', {
      method: 'POST',
      body: { text: `Go India! Cheer #${i}` },
      token: fan1Token,
    });
    assert.equal(ok.status, 201);
  }

  // 6th message within 10s -> 429
  const limited = await jsonReq('/api/matches/demo/chat', {
    method: 'POST',
    body: { text: 'One more message!' },
    token: fan1Token,
  });
  assert.equal(limited.status, 429);
});

test('6. Ask the match answers accurately from stored data and refuses unanswerable questions', async () => {
  // Current total: over 1 = 9 runs + seq7 (6) + seq8 (W) = 15/1 in 1.2 overs
  const scoreRes = await jsonReq('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the current score?' },
  });
  assert.equal(scoreRes.status, 200);
  assert.equal(scoreRes.data.refused, false);
  assert.match(scoreRes.data.answer, /15\/1/);

  const topRes = await jsonReq('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'Who is the top scorer?' },
  });
  assert.equal(topRes.status, 200);
  assert.equal(topRes.data.refused, false);
  assert.ok(topRes.data.answer.length > 5);

  const weatherRes = await jsonReq('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the weather forecast tomorrow?' },
  });
  assert.equal(weatherRes.status, 200);
  assert.equal(weatherRes.data.refused, true);
});

test('7. G2: Innings summary with 3 highlights is broadcast over WS and persisted when innings ends', async () => {
  // Currently at 1.2 overs in a 3-over innings (10 legal balls left to end innings 1)
  const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo`);
  const summaryPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for innings_summary WS event')), 5000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'innings_summary') {
        clearTimeout(timer);
        resolve(msg.summary);
      }
    });
    ws.on('error', reject);
  });

  await new Promise((resolve) => ws.once('open', resolve));

  // Bowl 10 legal balls (1 run each) to complete over 2 and over 3 (innings 1 ends)
  for (let i = 0; i < 10; i += 1) {
    const r = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
      body: { outcome: '1' },
      token: adminToken,
    });
    assert.equal(r.status, 201);
  }

  const wsSummary = await summaryPromise;
  ws.close();

  assert.equal(wsSummary.innings, 1);
  assert.equal(wsSummary.battingTeam, 'IND');
  assert.equal(wsSummary.runs, 25); // 15 + 10
  assert.equal(wsSummary.wickets, 1);
  assert.equal(wsSummary.overs, '3.0');
  assert.equal(wsSummary.highlights.length, 3);
  for (const line of wsSummary.highlights) {
    assert.equal(typeof line, 'string');
    assert.ok(line.length > 10);
  }

  // Persisted on GET /api/matches/demo
  const matchRes = await jsonReq('/api/matches/demo');
  assert.equal(matchRes.status, 200);
  assert.equal(matchRes.data.match.status, 'innings_break');
  assert.equal(matchRes.data.match.inningsSummaries.length, 1);
  assert.equal(matchRes.data.match.inningsSummaries[0].highlights.length, 3);
});

