/**
 * G1: Multi-instance WebSocket Hub pub/sub fan-out test.
 * Verifies two independent WsHub servers relay ball/chat events through the
 * pub/sub channel so clients on instance 2 receive events published on instance 1,
 * and clients on instance 1 receive each event exactly once (no echo duplicate).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { WsHub } = require('../src/services/wsHub');

function createInMemoryRedisBus() {
  const emitter = new EventEmitter();
  function createPeer() {
    const subscriptions = new Map();
    return {
      async publish(channel, message) {
        setImmediate(() => emitter.emit(channel, message));
        return 1;
      },
      async subscribe(channel, handler) {
        subscriptions.set(channel, handler);
        emitter.on(channel, handler);
      },
      async quit() {
        for (const [channel, handler] of subscriptions.entries()) {
          emitter.off(channel, handler);
        }
        subscriptions.clear();
      },
    };
  }
  return { createPeer };
}

test('G1: Two WsHub instances relay events via pub/sub without echoing duplicates', async () => {
  const bus = createInMemoryRedisBus();

  const hub1 = new WsHub({ instanceId: 'node-1' });
  const hub2 = new WsHub({ instanceId: 'node-2' });

  await hub1.attachPubSub(bus.createPeer(), bus.createPeer(), 'krikbuzz:test-events');
  await hub2.attachPubSub(bus.createPeer(), bus.createPeer(), 'krikbuzz:test-events');

  const server1 = http.createServer();
  const server2 = http.createServer();
  hub1.attach(server1);
  hub2.attach(server2);

  await Promise.all([
    new Promise((resolve) => server1.listen(0, '127.0.0.1', resolve)),
    new Promise((resolve) => server2.listen(0, '127.0.0.1', resolve)),
  ]);

  const port1 = server1.address().port;
  const port2 = server2.address().port;

  // Connect WITHOUT `since` so no DB replay query is needed
  const c1 = new WebSocket(`ws://127.0.0.1:${port1}/ws?matchId=demo`);
  const c2 = new WebSocket(`ws://127.0.0.1:${port2}/ws?matchId=demo`);

  await Promise.all([
    new Promise((resolve) => c1.once('open', resolve)),
    new Promise((resolve) => c2.once('open', resolve)),
  ]);

  const received1 = [];
  const received2 = [];
  c1.on('message', (raw) => received1.push(JSON.parse(raw.toString())));
  c2.on('message', (raw) => received2.push(JSON.parse(raw.toString())));

  // Instance 1 broadcasts a ball event; both c1 (local) and c2 (via pub/sub) must receive it ONCE
  const ballEvent = { type: 'ball', matchId: 'demo', seq: 42, outcomeLabel: '6', totalRuns: 6 };
  hub1.broadcast('demo', ballEvent);

  // Instance 2 broadcasts a chat event; both c2 (local) and c1 (via pub/sub) must receive it ONCE
  const chatEvent = { type: 'chat', matchId: 'demo', id: 'msg-1', text: 'Cross-instance cheer!' };
  hub2.broadcast('demo', chatEvent);

  await new Promise((resolve) => setTimeout(resolve, 120));

  c1.close();
  c2.close();
  await Promise.all([hub1.close(), hub2.close()]);
  await Promise.all([
    new Promise((resolve) => server1.close(resolve)),
    new Promise((resolve) => server2.close(resolve)),
  ]);

  // Each client received exactly 2 messages: 1 ball + 1 chat (zero echo duplicates!)
  assert.equal(received1.length, 2, `Client 1 expected 2 messages, got ${JSON.stringify(received1)}`);
  assert.equal(received2.length, 2, `Client 2 expected 2 messages, got ${JSON.stringify(received2)}`);

  assert.deepEqual(received1.find((m) => m.type === 'ball'), ballEvent);
  assert.deepEqual(received2.find((m) => m.type === 'ball'), ballEvent);
  assert.deepEqual(received1.find((m) => m.type === 'chat'), chatEvent);
  assert.deepEqual(received2.find((m) => m.type === 'chat'), chatEvent);
});
