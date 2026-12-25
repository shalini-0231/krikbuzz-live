# Krikbuzz Live — Architecture

This document covers the system design, real-time replay protocol, MongoDB data model, and engineering trade-offs behind Krikbuzz Live.

## 1. System Diagram

```mermaid
flowchart TB
  subgraph Client["React + Vite PWA (Mobile-First)"]
    UI["Scoreboard / Ball Feed / Scorecard / Predict / Chat / Ask AI"]
    Hook["useMatchLive (ws + exponential backoff + localStorage cache)"]
    SW["Service Worker (sw.js — offline shell & /api/matches cache)"]
  end

  subgraph Server["Node.js + Express 5 Backend"]
    REST["REST API (/api/auth, /api/matches)"]
    Engine["MatchEngine (mutex + atomic seq + looping demo simulator)"]
    WSHub["WsHub (native ws at /ws, replay buffer, heartbeat)"]
    AI["AIService (Gemini/Groq/OpenRouter/OpenAI + Grounded Guardrails)"]
    RL["Sliding-Window Rate Limiter (5 msgs / 10s)"]
  end

  DB[("MongoDB")]
  Redis[("Redis Pub/Sub (Optional G1)")]

  UI --> Hook
  Hook -- "HTTP /api/*" --> REST
  Hook <-- "WS /ws?matchId=demo&since=seq" --> WSHub
  SW -. "offline fallback" .-> UI

  REST --> RL
  REST --> AI
  REST --> DB
  REST --> Engine
  Engine --> DB
  Engine --> WSHub
  Engine -. "non-blocking async" .-> AI
  WSHub <--> Redis
```

## 2. Reconnect Replay Flow (Zero Gaps, Zero Duplicates)

Every delivery receives a strictly monotonically increasing integer `seq` via atomic MongoDB `$inc: { lastSeq: 1 }`. When the `demo` match finishes a game and loops to a new cycle, `currentCycle` increments while **`seq` never resets backwards**, so reconnecting clients with an older `since` parameter always replay cleanly.

```mermaid
sequenceDiagram
  participant C as WebSocket Client
  participant W as WsHub (/ws)
  participant DB as MongoDB (balls)
  participant E as MatchEngine

  C->>W: Connect /ws?matchId=demo&since=10
  Note over W: Register socket in room with replayState.active = true
  W->>DB: find({ matchId: "demo", seq: { $gt: 10 } }).sort({ seq: 1 })
  E->>W: broadcast(ball seq=13) (arrives mid-query!)
  Note over W: Pushed to client.replayState.ballBuffer (not sent early)
  DB-->>W: [ball 11, ball 12]
  W->>C: Send ball 11 (replay: true)
  W->>C: Send ball 12 (replay: true)
  Note over W: Drain ballBuffer sorted ascending; skip seq <= lastSentSeq (12)
  W->>C: Send ball 13
  Note over W: Flip replayState.active = false (direct live delivery)
  E->>W: broadcast(ball seq=14)
  W->>C: Send ball 14
```

## 3. Data Model (MongoDB / Mongoose)

```mermaid
erDiagram
  USER ||--o{ PREDICTION : submits
  USER ||--o{ CHAT_MESSAGE : sends
  MATCH ||--o{ BALL : contains
  MATCH ||--o{ PREDICTION : scopes
  MATCH ||--o{ CHAT_MESSAGE : hosts

  USER {
    ObjectId _id PK
    string email UK
    string passwordHash
    string name
    string role "fan | admin"
  }

  MATCH {
    string matchId UK "e.g. demo"
    string status "live | innings_break | completed"
    number currentCycle "increments on loop"
    number currentInnings "1 | 2"
    number lastSeq "monotonic counter"
    number target "innings 2 target"
    array inningsSummaries "G2 3-highlight summaries"
  }

  BALL {
    string matchId FK
    number cycle
    number seq "unique per matchId"
    number innings "1 | 2"
    number over "1-indexed"
    boolean legalBall "excludes wide/noball"
    number totalRuns
    boolean isWicket
    string commentary
    string commentarySource
  }

  PREDICTION {
    string matchId FK
    number cycle
    ObjectId userId FK
    number innings "1 | 2"
    number over "1-indexed"
    string bucket "0-5 | 6-10 | 11+"
    boolean scored
    number actualRuns
    number points "10 | 3 | 0"
  }

  CHAT_MESSAGE {
    string matchId FK
    ObjectId userId FK
    string userName
    string userRole
    string text "max 300 chars"
    date createdAt
  }
```

### Critical Indexes
- `User`: `{ email: 1 }` unique — prevents duplicate accounts.
- `Match`: `{ matchId: 1 }` unique — atomic `findOneAndUpdate({ matchId }, { $inc: { lastSeq: 1 } })` guarantees race-free sequence allocation.
- `Ball`: `{ matchId: 1, seq: 1 }` unique — fast ordered replay (`since=<seq>`); `{ matchId: 1, cycle: 1, innings: 1, seq: 1 }` — fast active-cycle scorecard aggregation.
- `Prediction`: `{ matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 }` unique — enforces **one prediction per fan per over** at the database layer (returns HTTP `409` on collision).
- `ChatMessage`: `{ matchId: 1, createdAt: -1 }` — fetches recent match chat quickly.

## 4. Key Engineering Trade-Offs

| Decision | Chosen Approach | Alternative Considered | Rationale |
|---|---|---|---|
| **WebSocket transport** | Native `ws` at `/ws` | Socket.IO | Exact match for the required `/ws?matchId=<id>&since=<seq>` contract, minimal framing overhead, and fast fan-out (`max=22ms` across 50 clients). |
| **Demo match looping** | Increment `currentCycle`; keep `lastSeq` strictly monotonic | Delete balls & reset `seq` to `1` | Deleting balls breaks reconnecting clients holding `since=40`. Separating `cycle` (scoreboard scope) from `seq` (global stream cursor) preserves both clean match restarts and strict monotonic replay. |
| **AI commentary latency** | Broadcast ball immediately with grounded template; upgrade commentary asynchronously (`type: "commentary"`) | Await LLM before broadcasting ball | An LLM call (300ms–3s) would violate the `< 1s` realtime SLA. Async enhancement guarantees instant live scores while still delivering LLM commentary when a key is configured. |
| **AI hallucination protection** | 3-layer guardrail: out-of-scope refusal filter + JSON-only facts prompt + numeric verifier + deterministic fallback | Free-form LLM prompt | Prevents invented player stats, ball speeds, or future predictions. If any number in an LLM reply is absent from the stored `MatchFacts` JSON, the reply is discarded cleanly. |
| **Chat moderation & rate limit ordering** | Run moderation (`422`) before consuming the `5/10s` delivery quota (`429`) | Consume quota before moderation | Keeps abusive/blocked attempts from falsely burning a user's valid message quota during contract checks and interactive use. For high-cost public traffic, an outer IP burst limiter should sit in front of any LLM moderation call. |
| **Multi-instance scaling (G1)** | Optional Redis pub/sub (`krikbuzz:events`) with `origin` echo suppression | Sticky single process only | Keeps local dev zero-dependency while enabling horizontal fan-out across 2+ Node processes by setting `REDIS_URL`. |
| **Rate limiter & leaderboard storage** | In-process `Map` limiter + MongoDB `$group` leaderboard | Redis sorted sets | Simple and exact for single-instance/demo scale; documented swap-in path for Redis at 100k+ fans. |
| **Wicket notifications (Bonus)** | Browser `Notification` API triggered on live wicket events | Server Web Push (VAPID) | Works with zero push-server secrets or third-party relays while the tab is open; trade-off is no background OS notification when the tab is completely closed. |

## 5. What Breaks First at 100,000 Fans

1. **Single-node WebSocket sockets & event loop (~10k–30k connections/node):** Deploy multiple gateway nodes behind an L4/L7 load balancer connected via **Redis pub/sub** (already supported via `REDIS_URL`) or a dedicated Go/Rust/edge WebSocket tier.
2. **Reconnect replay storm on MongoDB:** If 50k fans drop and reconnect at once, 50k simultaneous `Ball.find` queries hit the primary DB. Add a Redis/in-memory ring buffer of the last 200 balls per match plus read replicas and jittered exponential backoff (already on the client).
3. **Per-process chat rate limiter:** Swap the in-memory `Map` for Redis sorted sets (`ZREMRANGEBYSCORE` / `ZCARD` / `ZADD`) so `5 msgs / 10s` is enforced globally across instances.
4. **Leaderboard aggregation on read:** Replace `$group` over `predictions` with an incremental Redis sorted set (`ZINCRBY`) updated once when each over finishes.
5. **Fan-out CPU overhead:** Pre-serialize each event payload once per room (already done in `wsHub.broadcastLocal`), and shard rooms horizontally.
