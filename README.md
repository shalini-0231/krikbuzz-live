# Krikbuzz Live

A real-time, mobile-first cricket match centre built with **React + Vite**, **Node.js + Express 5**, native **WebSockets (`ws`)**, and **MongoDB (Mongoose)** — with an always-live looping demo match, zero-gap reconnect replay, over predictions & live leaderboard, moderated fan chat, grounded AI commentary, and grounded "Ask the Match" Q&A (including voice input and offline PWA scorecard caching).

## Architecture

```mermaid
flowchart LR
  Client["React PWA Client (Mobile-first)"]
  API["Express 5 REST API"]
  WS["Native WebSocket Hub (/ws)"]
  Sim["Always-Live Ball Simulator (demo)"]
  AI["AI Service (Gemini/Groq/OpenRouter/OpenAI + Grounded Fallback)"]
  DB[("MongoDB")]
  Redis[("Redis Pub/Sub (Optional G1)")]

  Client -- "REST (Auth, Matches, Predict, Chat, Ask)" --> API
  Client <-- "WS /ws?matchId=demo&since=seq" --> WS
  Sim --> API
  API --> DB
  API --> AI
  API --> WS
  WS <--> Redis
```

## Quick Start

### Prerequisites
- Node.js 20+ (tested on v22.20.0)
- MongoDB running locally on `mongodb://127.0.0.1:27017` (or set `MONGO_URI` in `backend/.env`)

### 1. Start the Backend
```powershell
cd backend
Copy-Item .env.example .env   # optional — sensible defaults exist
npm install
npm run dev                   # starts http://localhost:5000 + demo ball simulator
```

Default seeded admin account (enforced strictly on server; public signup always assigns `fan`):
- **Email:** `admin@krikbuzz.live`
- **Password:** `Admin@123`

*(Override via `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `backend/.env`.)*

### 2. Start the Frontend
```powershell
cd frontend
npm install
npm run dev                   # starts http://localhost:5173 (proxies /api and /ws to :5000)
```

### 3. Optional: Real LLM Provider
Set **any one** of these in `backend/.env` (auto-detected):
- `GEMINI_API_KEY` (default model: `gemini-2.0-flash`)
- `GROQ_API_KEY` (default model: `llama-3.1-8b-instant`)
- `OPENROUTER_API_KEY` (default model: `meta-llama/llama-3.1-8b-instruct:free`)
- `OPENAI_API_KEY` (default model: `gpt-4o-mini`)

Without an API key, Krikbuzz Live uses its deterministic fact-grounded commentary, Q&A, innings summary, and policy moderation engine — zero invented stats and zero external failures.

### 4. Optional: Scale WebSocket Hub Across 2 Instances with Redis (G1)
```powershell
cd backend
npm install redis
```
Start two backend instances pointing at the same MongoDB and Redis:
```powershell
$env:PORT=5000; $env:INSTANCE_ID="node-1"; $env:REDIS_URL="redis://127.0.0.1:6379"; $env:ENABLE_SIMULATOR="true"; npm start
$env:PORT=5001; $env:INSTANCE_ID="node-2"; $env:REDIS_URL="redis://127.0.0.1:6379"; $env:ENABLE_SIMULATOR="false"; npm start
```
Both instances broadcast events to local clients immediately and publish/subscribe over channel `krikbuzz:events` (ignoring their own `origin` instance ID).

---

## API & WebSocket Contract

| Endpoint | Auth | Description |
|---|---|---|
| `GET /api/health` | Public | Returns exact `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (`role` always `"fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Returns current user |
| `GET /api/matches` | Public | Lists matches with live computed scorecards |
| `GET /api/matches/:id` | Public | Full match state + scorecard + innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq`, sorted ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Native WebSocket; replays missed balls in order before live ones (`type: "ball"`, increasing integer `seq`) |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); locks when over starts; 1 per fan per over |
| `GET /api/matches/:id/predictions/me` | Bearer | Current fan's predictions for the active cycle |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked leaderboard (`10` exact, `3` adjacent, `0` opposite) |
| `GET /api/matches/:id/chat` | Public | Recent chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` — moderation blocks abuse (**HTTP 422**), rate limit 5 msgs/10s (**HTTP 429**) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, refused, source }` |
| `POST /api/matches/:id/simulate` | **Admin only** | Triggers next ball (`{ outcome? }`) or `{ action: "pause" \| "resume" \| "reset" }` |

---

## Tests & Benchmarks

Run from `backend/`:
```powershell
npm test               # 8 unit tests (scorecard, overs, run rate, scoring, grounding, moderation)
npm run test:contract  # 6 end-to-end API + WebSocket contract tests (uses isolated test DB)
npm run test:load      # 50 concurrent WebSocket clients latency benchmark (< 1000ms SLA)
```

Verified results on this machine:
- Unit tests: **8/8 pass**
- Contract tests: **6/6 pass**
- 50-client WS load test (250 total deliveries): `min=8ms  p50=12ms  p95=22ms  max=22ms` (**PASS**)

---

## Walkthrough Notes

### 1. How a reconnecting fan gets missed balls (zero gaps, zero duplicates)
- Every ball gets a **strictly monotonically increasing `seq`** via atomic MongoDB `$inc: { lastSeq: 1 }` (even when the `demo` match loops to a new cycle, `seq` never resets backwards!).
- The client persists `lastSeq` in memory + `localStorage` and reconnects to `/ws?matchId=demo&since=<lastSeq>`.
- In [`wsHub.js`](backend/src/services/wsHub.js), the server registers the socket in the match room **in buffering mode** (`replayState.active = true`), queries MongoDB for `{ seq: { $gt: since } }` sorted ascending, sends all missed balls in order, **synchronously drains any live balls buffered while the DB query was in flight** (deduplicating via `seq > lastSentSeq`), and only then flips the socket to direct live delivery.

### 2. How we stop the AI from inventing stats
Three layered guardrails in [`aiService.js`](backend/src/services/aiService.js):
1. **Out-of-scope refusal filter:** Rejects questions not answerable from stored deliveries (weather, salaries, ball speeds, umpires, career stats, future winners) before any LLM call.
2. **Strict JSON grounding:** When an LLM is configured, it receives *only* the computed `MatchFacts` JSON from stored MongoDB balls (never raw memory or web data) with explicit instructions to reply `REFUSE:` if unanswerable.
3. **Numeric grounding verifier:** Extracts every number from the LLM's reply and verifies it exists in the verified `MatchFacts` JSON; any mismatch discards the LLM output and falls back to the deterministic DB-backed answer engine.

### 3. What breaks first at 100,000 fans (and how to scale)
1. **Single-node WebSocket fan-out & file descriptors (~10k–30k sockets/node):** Horizontal scale behind an L4/L7 load balancer with sticky sessions and **Redis pub/sub** (already wired in `wsHub.js` via `REDIS_URL`) — or a dedicated fan-out edge tier (e.g., Go/Rust WS gateway, Cloudflare Durable Objects, or Ably/Pusher).
2. **In-memory chat rate limiter:** Currently a per-process `Map`; at multi-instance scale, move to Redis sorted sets (`ZREMRANGEBYSCORE` / `ZCARD` / `ZADD`) or Lua script so limits stay global.
3. **Replay storm on reconnect:** If a network blip drops 50k fans at once, 50k simultaneous MongoDB `Ball.find` queries will hammer the primary DB. Add **Redis/in-memory ring buffer of the last 200 balls per match**, HTTP jittered exponential backoff (already on client!), and read replicas.
4. **Live leaderboard aggregation:** Replace on-read `$group` aggregation with an incremental Redis Sorted Set (`ZINCRBY leaderboard:<matchId> <points> <userId>`) updated once per completed over.
5. **Pre-serialized broadcasts:** Serialize the JSON payload **once** per ball (already done in `wsHub.broadcastLocal`), and shard rooms across worker threads/nodes.

