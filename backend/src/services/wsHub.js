const { WebSocketServer, WebSocket } = require('ws');
const config = require('../config/env');
const Ball = require('../models/Ball');

class WsHub {
  constructor({ instanceId } = {}) {
    this.instanceId = instanceId || config.instanceId;
    this.wss = null;
    this.rooms = new Map(); // matchId -> Set<WebSocket>
    this.heartbeatTimer = null;
    this.redisPub = null;
    this.redisSub = null;
    this.redisEnabled = false;
    this.pubSubChannel = 'krikbuzz:events';
  }

  async attachPubSub(pub, sub, channel = 'krikbuzz:events') {
    this.redisPub = pub;
    this.redisSub = sub;
    this.pubSubChannel = channel;

    await this.redisSub.subscribe(channel, (raw) => {
      try {
        const envelope = JSON.parse(raw);
        if (envelope.origin === this.instanceId) return;
        this.broadcastLocal(envelope.matchId, envelope.payload);
      } catch (err) {
        console.error('Redis message parse error:', err.message);
      }
    });

    this.redisEnabled = true;
    return true;
  }

  async initRedisIfConfigured() {
    if (!config.redisUrl) return false;
    try {
      // G1 multi-instance horizontal scaling via Redis pub/sub
      const { createClient } = require('redis');
      const pub = createClient({ url: config.redisUrl });
      const sub = pub.duplicate();

      pub.on('error', (err) => console.error('Redis pub error:', err.message));
      sub.on('error', (err) => console.error('Redis sub error:', err.message));

      await Promise.all([pub.connect(), sub.connect()]);
      await this.attachPubSub(pub, sub, 'krikbuzz:events');

      console.log(`Redis pub/sub enabled (${this.instanceId})`);
      return true;
    } catch (err) {
      console.warn('Redis pub/sub unavailable, running single-instance mode:', err.message);
      this.redisEnabled = false;
      return false;
    }
  }

  attach(server) {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      this.handleConnection(ws, req).catch((err) => {
        console.error('WebSocket connection error:', err);
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, 'Internal server error');
        }
      });
    });

    this.wss.on('error', (err) => {
      console.error('WebSocket server error:', err);
    });

    // Heartbeat to remove dead sockets
    this.heartbeatTimer = setInterval(() => {
      for (const clientSet of this.rooms.values()) {
        for (const ws of clientSet) {
          if (ws.isAlive === false) {
            ws.terminate();
            clientSet.delete(ws);
            continue;
          }
          ws.isAlive = false;
          try {
            ws.ping();
          } catch {
            // ignore ping failure
          }
        }
      }
    }, 30000);
    if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();

    return this.wss;
  }

  addToRoom(matchId, ws) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(ws);
  }

  removeFromRoom(matchId, ws) {
    const set = this.rooms.get(matchId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      this.rooms.delete(matchId);
    }
  }

  safeSend(ws, data) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(typeof data === 'string' ? data : JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  async handleConnection(ws, req) {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const hasSince = rawSince !== null && rawSince !== '' && !Number.isNaN(Number(rawSince));
    const sinceSeq = hasSince ? Math.max(0, Math.floor(Number(rawSince))) : null;

    ws.matchId = matchId;
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // If reconnecting with `since`, buffer live ball messages while querying DB
    ws.replayState = hasSince
      ? { active: true, ballBuffer: [], eventBuffer: [] }
      : { active: false, ballBuffer: [], eventBuffer: [] };

    this.addToRoom(matchId, ws);

    ws.on('close', () => {
      this.removeFromRoom(matchId, ws);
    });

    ws.on('error', () => {
      this.removeFromRoom(matchId, ws);
    });

    if (hasSince) {
      try {
        const missedBalls = await Ball.find({
          matchId,
          seq: { $gt: sinceSeq },
        })
          .sort({ seq: 1 })
          .lean();

        if (ws.readyState !== WebSocket.OPEN) {
          this.removeFromRoom(matchId, ws);
          return;
        }

        // Synchronously send DB replay + drain buffered live balls with dedupe
        let lastSentSeq = sinceSeq;

        for (const ball of missedBalls) {
          if (ball.seq > lastSentSeq) {
            this.safeSend(ws, {
              type: 'ball',
              replay: true,
              id: ball._id.toString(),
              matchId: ball.matchId,
              cycle: ball.cycle,
              seq: ball.seq,
              innings: ball.innings,
              over: ball.over,
              ballInOver: ball.ballInOver,
              overLabel: ball.overLabel,
              legalBall: ball.legalBall,
              battingTeam: ball.battingTeam,
              bowlingTeam: ball.bowlingTeam,
              batter: ball.batter,
              nonStriker: ball.nonStriker,
              bowler: ball.bowler,
              runsOffBat: ball.runsOffBat,
              extras: ball.extras,
              extraType: ball.extraType,
              totalRuns: ball.totalRuns,
              isWicket: ball.isWicket,
              wicketType: ball.wicketType,
              dismissedBatter: ball.dismissedBatter,
              outcomeLabel: ball.outcomeLabel,
              commentary: ball.commentary,
              commentarySource: ball.commentarySource,
              inningsEnded: ball.inningsEnded,
              matchEnded: ball.matchEnded,
              timestamp: ball.createdAt ? new Date(ball.createdAt).toISOString() : new Date().toISOString(),
            });
            lastSentSeq = ball.seq;
          }
        }

        // Drain any live balls that arrived while DB query was in flight
        const bufferedBalls = ws.replayState.ballBuffer.sort((a, b) => a.seq - b.seq);
        for (const liveBall of bufferedBalls) {
          if (liveBall.seq > lastSentSeq) {
            this.safeSend(ws, liveBall);
            lastSentSeq = liveBall.seq;
          }
        }

        // Drain non-ball events (commentary updates, chat, leaderboard) buffered during replay
        const bufferedEvents = ws.replayState.eventBuffer;
        ws.replayState = { active: false, ballBuffer: [], eventBuffer: [] };

        for (const evt of bufferedEvents) {
          this.safeSend(ws, evt);
        }
      } catch (err) {
        ws.replayState = { active: false, ballBuffer: [], eventBuffer: [] };
        console.error(`Replay failed for match ${matchId} since ${sinceSeq}:`, err);
      }
    }
  }

  broadcastLocal(matchId, payload) {
    const clients = this.rooms.get(matchId);
    if (!clients || clients.size === 0) return;

    const serialized = JSON.stringify(payload);
    for (const ws of clients) {
      if (ws.readyState !== WebSocket.OPEN) {
        clients.delete(ws);
        continue;
      }
      if (ws.replayState && ws.replayState.active) {
        if (payload.type === 'ball') {
          ws.replayState.ballBuffer.push(payload);
        } else {
          ws.replayState.eventBuffer.push(serialized);
        }
        continue;
      }
      try {
        ws.send(serialized);
      } catch {
        clients.delete(ws);
      }
    }
  }

  broadcast(matchId, payload) {
    // Always deliver immediately to local clients for <1s fan-out
    this.broadcastLocal(matchId, payload);

    // Publish to Redis so sibling instances also fan out (G1)
    if (this.redisEnabled && this.redisPub) {
      this.redisPub
        .publish(
          this.pubSubChannel,
          JSON.stringify({
            origin: this.instanceId,
            matchId,
            payload,
          })
        )
        .catch((err) => console.error('Redis publish failed:', err.message));
    }
  }

  getClientCount(matchId) {
    if (matchId) {
      return this.rooms.get(matchId)?.size || 0;
    }
    let total = 0;
    for (const set of this.rooms.values()) total += set.size;
    return total;
  }

  async close() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.wss) {
      await new Promise((resolve) => this.wss.close(resolve));
      this.wss = null;
    }
    this.rooms.clear();
    if (this.redisPub && typeof this.redisPub.quit === 'function') {
      await this.redisPub.quit().catch(() => {});
    }
    if (this.redisSub && typeof this.redisSub.quit === 'function') {
      await this.redisSub.quit().catch(() => {});
    }
  }
}

const wsHub = new WsHub();

module.exports = { wsHub, WsHub };

